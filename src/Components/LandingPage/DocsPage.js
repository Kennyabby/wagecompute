import './SubPages.css'
import './DocsPage.css'
import { useEffect, useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import PageShell from './ds/PageShell'
import { FiLock, FiSettings, FiUsers, FiShoppingBag, FiCheckCircle } from 'react-icons/fi'

const DocsPage = () => {
  const { storePath } = useContext(ContextProvider)
  const [activeTab, setActiveTab] = useState('getting-started')

  useEffect(() => {
    storePath('docs')
    // Title and initial scroll are handled by PageShell.
  }, [storePath])

  const sections = [
    {
      id: 'auth',
      title: 'Authentication',
      icon: <FiLock />,
      topics: [
        { id: 'login', title: 'Login Process' },
        { id: 'tenant-admin-login', title: 'Tenant Admin Root Login' },
        { id: 'signup', title: 'Sign Up' },
        { id: 'forgot-password', title: 'Forgot Password' },
      ]
    },
    {
      id: 'onboarding',
      title: 'Onboarding',
      icon: <FiCheckCircle />,
      topics: [
        { id: 'tenant-setup', title: 'Company Onboarding' },
        { id: 'pricing-apps', title: 'App Selection' },
        { id: 'payments', title: 'Payment Processing' },
        { id: 'guide', title: 'Tours & Epsilon Guide' },
      ]
    },
    {
      id: 'setup',
      title: 'System Setup',
      icon: <FiSettings />,
      topics: [
        { id: 'chart-of-accounts', title: 'Chart of Accounts' },
        { id: 'account-mapping', title: 'Account Mapping' },
        { id: 'accounting-operations', title: 'Journals, Closings & Reports' },
        { id: 'vat', title: 'VAT' },
        { id: 'settings-guide', title: 'Settings Masterclass' },
        { id: 'billing-admin', title: 'Billing & Central Admin' },
      ]
    },
    {
      id: 'hr-admin',
      title: 'HR & Admin',
      icon: <FiUsers />,
      topics: [
        { id: 'org-structure', title: 'Org Structure' },
        { id: 'user-management', title: 'User Management' },
        { id: 'attendance-payroll', title: 'Attendance & Payroll' },
        { id: 'hrm', title: 'HRM Module' },
      ]
    },
    {
      id: 'commerce',
      title: 'Commerce & POS',
      icon: <FiShoppingBag />,
      topics: [
        { id: 'pos-ops', title: 'POS Operations' },
        { id: 'inventory', title: 'Inventory Management' },
        { id: 'cost-corrections', title: 'Cost corrections' },
        { id: 'landed-cost', title: 'Landed cost and invoice matching' },
        { id: 'production-orders', title: 'Production & Assembly' },
        { id: 'assets', title: 'Asset Management' },
        { id: 'asset-care', title: 'Asset custody and maintenance' },
        { id: 'cost-lines', title: 'Cost lines' },
        { id: 'budgets', title: 'Budgets' },
        { id: 'projects', title: 'Projects and timesheets' },
        { id: 'sites', title: 'Construction sites' },
        { id: 'grants', title: 'Grants and distributions' },
        { id: 'fleet', title: 'Fleet and haulage' },
        { id: 'farm', title: 'Farm' },
        { id: 'manufacturing', title: 'Work orders and material planning' },
        { id: 'school', title: 'School' },
        { id: 'clinic', title: 'Clinic' },
        { id: 'sales-purchase', title: 'Sales & Purchases' },
        { id: 'recurring-billing', title: 'Recurring billing and statements' },
        { id: 'logistics-expenses', title: 'Delivery & Expenses' },
        { id: 'staff-debt', title: 'Staff debt and shortages' },
        { id: 'delivery-runs', title: 'Delivery runs' },
        { id: 'accommodation', title: 'Accommodation' },
        { id: 'folios', title: 'Folios' },
        { id: 'price-lists', title: 'Price lists and promotions' },
        { id: 'returns', title: 'Returns, loyalty and vouchers' },
        { id: 'front-office', title: 'Hotel front office' },
        { id: 'kitchen', title: 'Kitchen display and recipes' },
        { id: 'controlled', title: 'Controlled products' },
        { id: 'forecourt', title: 'Forecourt' },
      ]
    }
  ]

  const renderContent = () => {
    switch (activeTab) {
      case 'login':
        return (
          <article className="docs-article">
            <h1>Login Process</h1>
            <p>Accessing your Enterprise Compute workspace is secure and straightforward. The login system supports multi-tenant isolation, ensuring your data remains private.</p>
            
            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Visit Login Page</h4>
              <p>Navigate to the login portal. You will be prompted to enter your registered email address and password.</p>
            </div>

            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Tenant Validation</h4>
              <p>Normal users should sign in through their tenant workspace URL, such as <code>company.epxcentral.com</code> or <code>company.localhost:3000</code> during local development.</p>
            </div>

            <div className="docs-note">
              <h4>Human check</h4>
              <p>Every sign-in page, including the till sign-in, and every public form (sign-up, forgot password, contact and help, the desktop licence portal) shows a Cloudflare check above its button. It usually ticks itself within a second or two; the button works once it does. Each attempt needs a fresh check, so after a failed sign-in it runs again. If it cannot load, check the connection or turn off anything that blocks scripts, then refresh the page. The desktop app has no such check.</p>
            </div>

            <div className="docs-note">
              <h4>Note on Session Security</h4>
              <p>Sessions are valid for 24 hours. After this period, or upon explicit logout, you will need to re-authenticate.</p>
            </div>

            <div className="docs-note">
              <h4>VPNs and hosted networks</h4>
              <p>The website, every workspace, Central Admin and the API answer a visitor on a VPN, a hosting or cloud server, or Tor with a bare &quot;not found&quot;, as if nothing were there. The addresses come from free public lists of VPN providers, datacenters and Tor exits, refreshed daily on the server and weekly on the website. A VPN that uses ordinary home internet addresses is not on those lists and is not caught.</p>
              <p>Search engines and link previews (Google, Bing, Apple, Meta and WhatsApp, LinkedIn, X) still get in once their address passes a reverse DNS check, so the site stays in search results; naming yourself Googlebot is not enough. Payment notifications from Paystack are let through, and so is iCloud Private Relay on iPhones, iPads and Macs: Apple publishes its exit addresses, and the relay only carries Safari and Apple-device traffic, so it cannot be pointed at scripts or tools the way a VPN can. Using the site from a cloud desktop or a company VPN needs that address added to the network exceptions.</p>
            </div>

            <div className="docs-note">
              <h4>Tills</h4>
              <p>A non-admin whose first page after signing in is POS, Delivery or Accommodation (chosen in Settings, or the first of those they hold) gets the till sign-in on that browser: a full-screen clock with a Staff ID and PIN keypad. Everyone else gets the normal sign-in page.</p>
              <p>On a till, 5 minutes without a touch, click or key locks the screen over the page in use. Resume work lifts the lock and everything is as it was, including an open order. Sign out ends the session. Refreshing the page or opening another tab does not get past the lock, and a barcode scanner cannot add items behind it.</p>
            </div>
          </article>
        )

      case 'tenant-admin-login':
        return (
          <article className="docs-article">
            <h1>Tenant Admin Root Login</h1>
            <p>Tenant administrators can sign in from the root platform address and be routed safely into their company workspace.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Start From Root Platform</h4>
              <p>Admins may log in from <code>epxcentral.com/login</code>. In local development, <code>localhost:3000/login</code> behaves the same way.</p>
            </div>

            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Admin-Only Verification</h4>
              <p>The server checks the central profile and confirms the matching tenant profile is an administrator. Non-admins and wrong credentials receive the same safe invalid-login message.</p>
            </div>

            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Secure Workspace Handoff</h4>
              <p>After verification, the system creates a short-lived handoff code and redirects the admin to <code>tenant.epxcentral.com</code> or <code>tenant.localhost:3000</code>. The handoff is redeemed inside the tenant workspace and the dashboard opens from there.</p>
            </div>

            <div className="docs-note">
              <h4>Security Note</h4>
              <p>Sub-users must log in through their tenant subdomain. The root platform login is reserved for tenant administrators only.</p>
            </div>
          </article>
        )

      case 'signup':
        return (
          <article className="docs-article">
            <h1>Sign Up & Registration</h1>
            <p>Signing up creates a workspace of its own for your business, at its own address.</p>

            <h3>Registration Steps</h3>
            <ol>
              <li><strong>Work email:</strong> Enter the email you will sign in with.</li>
              <li><strong>Code:</strong> Enter the six-digit code emailed to it.</li>
              <li><strong>Business details:</strong> Business name, workspace address, your name, a password and the office address.</li>
              <li><strong>Industry:</strong> Pick one of 14 industries, or Something else.</li>
              <li><strong>People and pay:</strong> Basic Payroll or HRM.</li>
              <li><strong>Epsilon:</strong> Optional seats for the AI assistant, paid after signup.</li>
            </ol>

            <h3>What the industry does</h3>
            <p>It adds starter product categories, such as Room for hotels, which Accommodation needs to find rooms, and sets the till to restaurant mode for restaurants and hotels. It also hides Settings sections the business has no use for, such as Receipts for a non-profit. A section stays while the workspace has bought a module it serves or has saved values in it.</p>
            <p>Fields and choices inside each module follow the industry too. The kitchen person on a sales day, Restaurant mode in POS settings, kitchen and bar slips, VIP prices and menu codes are there only where food is served: restaurants, hotels, and any workspace that has the Kitchen module. A folio is opened for a patient in a clinic and a student in a school. Order Delivery shows where the workspace also has POS, since it hands out what was ordered at the till. A value already saved in one of these fields stays in view, and a workspace with no industry sees everything.</p>
            <p>The side menu lists the industry&apos;s modules first, and the dashboard shows the sections that industry looks at most, such as POS sessions and stock alerts first for a shop. Someone with no default module of their own starts on the industry&apos;s first page they can open, such as Accommodation for a hotel. A few modules take the industry&apos;s name for them: Folios are Guest folios for a hotel, House accounts for a restaurant, Student accounts for a school and Patient accounts for a clinic, and Customers &amp; Vendors are Clients &amp; Vendors for professional services. This only changes order and names; nobody sees a page they could not open before.</p>
            <p>Settings follows the industry too. A section named after it, such as Healthcare set-up, lists what each module needs before staff use it and opens the right page. Accounting Links, General Config, Approval Rules and the permissions in Team Access show the parts the workspace&apos;s modules use, its own first. A link still missing, a rule somebody is on and a permission somebody holds always show, whatever they belong to.</p>
            <p>Income accounts of your own: Accounting Links decides which income account each sale goes to, and any income account in the Chart of Accounts can be chosen, including ones the company added. Each module has its usual account (Orders for till sales, Corporate Sales for invoices, and Projects, School, Clinic, Front office, Fleet, Grants and the others each have their own). Revenue by Product or Service gives one product, service or room its own account, Revenue by Product Category does it for a whole category, and Revenue by Sales Point for a till. They are looked at in that order, then the Service Revenue and Product Revenue links under Sales, then the module&apos;s usual account. An account picked on an invoice line, recurring bill, folio charge, school fee or clinic service comes before all of these. A till order with items of different accounts is split between them, and a refund comes off the same accounts unless one account was chosen for all refunds. The change applies to sales posted from then on: entries already in the ledger stay on the account they were posted to. The dashboard, Profit and Loss, the stock report and Epsilon&apos;s sales reports count every income account.</p>
            <p>The dashboard has a section of figures for the industry, such as patients and beds for a clinic or litres and pump shifts for a filling station. Each card needs its module and the person&apos;s permission for it. Rentals, on the dashboard and in Sales, is for restaurants and hotels, and shows elsewhere only when a rental has been posted.</p>
            <p>A free trial opens the modules of the industry picked at registration, or the general set for Something else. Trials that began before this keep the modules they had. A workspace can add any other module that has a price in Settings, Billing, whatever its industry. The list there puts its own industry&apos;s modules first, then those for any business, then those made for particular industries with whose they are. Adding one never changes the modules it already has.</p>
            <p>Changing the industry later never turns a module on or off and never changes who can do what. Something else is a general workspace that sees every section and the usual dashboard, the same as every workspace made before industries.</p>

            <h3>Changing it later</h3>
            <p>A workspace admin chooses or changes the industry in Settings, Company Profile, Industry. The card shows the modules that industry uses and its starter categories, and can add the categories the workspace does not have yet. Existing categories, the till mode, modules and permissions stay as they are. Every change is listed in Settings, Change history.</p>

            <div className="docs-note">
              <h4>Domain Uniqueness</h4>
              <p>Subdomains cannot be changed after registration. Choose a name that aligns with your brand permanently.</p>
            </div>
          </article>
        )

      case 'forgot-password':
        return (
          <article className="docs-article">
            <h1>Forgot Password</h1>
            <p>Only the workspace owner, the admin who signed the company up, resets their password this way. Everyone else asks an admin to reset theirs in Team Access.</p>

            <div className="docs-step">
              <h4>Enter the owner email</h4>
              <p>Click "Forgot password" on the sign-in page. On your workspace&apos;s own address the owner email is all it asks for, and an email that is not this workspace&apos;s owner is told so. On the main site, an email that owns one workspace gets a code; one that owns several gets a list of them, so you can open the right one and ask from there.</p>
            </div>

            <div className="docs-step">
              <h4>Enter the code</h4>
              <p>The 6-digit code is valid for 10 minutes and allows 5 tries. Check your spam folder if it has not arrived within 2 minutes.</p>
            </div>

            <div className="docs-step">
              <h4>Choose a new password and sign in</h4>
              <p>Every session that used the old password is signed out. Signing in from the main site takes you on to your workspace. Repeated wrong emails or codes are blocked for 15 minutes.</p>
            </div>
          </article>
        )

      case 'tenant-setup':
        return (
          <article className="docs-article">
            <h1>Company Onboarding</h1>
            <p>Once registered, the onboarding process initializes your private infrastructure.</p>
            
            <h3>The Initialization Sequence</h3>
            <ul>
              <li><strong>Database Provisioning:</strong> A dedicated MongoDB instance is created for your tenant.</li>
              <li><strong>Schema Seeding:</strong> Default collections for settings, users, and logs are established.</li>
              <li><strong>Admin Profile:</strong> Your registration account is promoted to the "Super Admin" role.</li>
            </ul>

            <div className="docs-note">
              <h4>First Login Experience</h4>
              <p>During the first login, the system may take up to 15 seconds to finalize your workspace environment.</p>
            </div>
          </article>
        )

      case 'pricing-apps':
        return (
          <article className="docs-article">
            <h1>App Selection & Pricing</h1>
            <p>Enterprise Compute is modular. You only pay for the modules you use.</p>
            
            <table className="docs-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Key Features</th>
                  <th>Billing Unit</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>HR & Payroll</td>
                  <td>Attendance, Salaries, Tax</td>
                  <td>Per Employee</td>
                </tr>
                <tr>
                  <td>Point of Sales</td>
                  <td>Terminal, Invoicing, Tables</td>
                  <td>Per Terminal</td>
                </tr>
                <tr>
                  <td>Inventory</td>
                  <td>Stock, Warehouse, Transfer</td>
                  <td>Flat Rate</td>
                </tr>
              </tbody>
            </table>

            <h3>Activating Modules</h3>
            <p>Navigate to the "Apps" or "Pricing" section in your dashboard. Toggling a module will instantly update your workspace sidebar with the corresponding features.</p>
          </article>
        )

      case 'payments':
        return (
          <article className="docs-article">
            <h1>Live Paystack Payments</h1>
            <p>Enterprise Compute integrates with Paystack for secure subscription checkout, payment verification, invoices, and tenant billing records.</p>
            
            <div className="docs-step">
              <h4>Initiating Payment</h4>
              <p>Payments can begin from the public pricing page or from the tenant Settings Billing section. Tenants can use configured Paystack test or live mode depending on platform settings.</p>
            </div>

            <div className="docs-step">
              <h4>Verification</h4>
              <p>After checkout, the confirmation page verifies the transaction with Paystack before marking the order as paid. Webhooks and manual verification flows reconcile pending orders if a network interruption delays the first update.</p>
            </div>

            <div className="docs-note">
              <h4>Trial and Expiry</h4>
              <p>New tenants receive a 14-day Standard trial. Warning banners appear before expiry, and expired or unconfigured tenants are guided to billing or setup before continuing.</p>
            </div>
          </article>
        )

      case 'guide':
        return (
          <article className="docs-article">
            <h1>Tours and Epsilon AI (Tour and Guide)</h1>
            <p>Press <strong>Guide and tours</strong> at the bottom of the side menu to take a module's tour, see what is left to set up, or ask Epsilon AI (Tour and Guide) a question.</p>

            <div className="docs-step">
              <h4>Tours</h4>
              <p>The first time you open a module, a tour teaches you how to use it, one part at a time. It opens each tab and sub-tab itself and shows you how to use what is inside, so one tour covers the whole module. Each HRM page and each Business Central page has a tour of its own.</p>
              <p>Press Next and Back to move, or use the arrow keys. Skip tour, or Escape, closes it. You can take a tour again at any time from Guide and tours, Show me around.</p>
              <p>Tours only show the tabs, buttons and sections your permissions allow. Parts you cannot use are passed over.</p>
              <p>Ask about this, on any step, pauses the tour and opens Epsilon AI (Tour and Guide) with a question about that step. Closing it carries on from the same step; if you moved to another screen meanwhile, Guide and tours offers to continue from it when you come back.</p>
              <p>A module that still needs setting up shows its setup screen first, and its tour waits until the setup is done. Help me set this up, on the setup screen, asks Epsilon AI (Tour and Guide) what is still missing for that module.</p>
            </div>

            <div className="docs-step">
              <h4>New for you</h4>
              <p>When you are given access to something you have not been shown, such as a new tab or button, the screen offers a short tour of just that part. Show me takes it; Not now dismisses it.</p>
              <p>What you have been shown is remembered, so if access is taken away and given back later, you are not shown it again. When a screen changes, the people who can use the changed part are offered it the same way. The parts inside a record or window, such as an employee file, a purchase or the till’s payment window, are offered the same way the first time you open one.</p>
            </div>

            <div className="docs-step">
              <h4>Getting set up</h4>
              <p>The Guide panel lists the setup most workspaces need, with a tick for each part that is done: payment methods, warehouses and locations, units of measure, categories, the chart of accounts, account links, departments, positions, employees and products. Only the lines for the modules you use are shown.</p>
              <p>Help asks about that line. Open goes to the screen where it is set up. Settings lines show Admin only to people who cannot change Settings.</p>
            </div>

            <div className="docs-step">
              <h4>Epsilon AI (Tour and Guide)</h4>
              <p>It answers questions about using the modules and setting up the workspace, only for the modules your permissions allow. For anything else it tells you an admin can give access.</p>
              <p>It does not read your records, so questions about your own sales, stock or staff belong to Epsilon AI in the workspace. Do not type personal details, bank details or passwords into it.</p>
              <p>Epsilon AI in the workspace answers general questions about how to use the modules without using your Epsilon tokens. Questions about your own records use tokens as before.</p>
              <p>Both explain the Business Central module in full: every page, every dashboard tile and section, every report and each of its columns, how each figure is worked out, reconciliation, accountability, and which reports answer questions about profit, margins, cash, stock and what is owed. Each explains only the Business Central pages and reports your Business Central access lets you open. Epsilon also reads your Business Central figures, with the same checks as your own Business Central pages: the dashboard for any period, branch or location; any report you may open, and the entries behind a figure; a financial analysis of a period (margins, expenses, days to collect from customers, days to pay vendors, days stock is held, how long cash is tied up, and whether cash covers what is owed); the months of a year against the year before; what a change in prices, volume, costs or expenses would have done to profit; reconciliation runs, accountability, sync and e-invoicing. The ratios are worked out on the server from your figures, and projections are marked as estimates. Budgets are not read from Business Central yet. The dashboard, reports, reconciliation and accountability pages each have an Ask Epsilon button that opens Epsilon with a question about what is on the screen, for you to send. Questions that need your figures always go to the paid model; the free models never see them.</p>
            </div>

            <div className="docs-step">
              <h4>The Epsilon chat</h4>
              <p>Press the green button at the bottom right to open Epsilon. An empty chat offers a few questions to start with. Type a question and press Enter, or press the microphone to talk. Something sent while Epsilon is still answering waits and goes as soon as the answer ends.</p>
              <p>The buttons at the top read replies aloud, reload the chat, open it full screen with your past chats beside it, and close it. Chat options starts a new chat, shows past chats, sets how long answers are and switches between light and dark.</p>
              <p>Under every reply you see the tokens it used and their cost, what is left in your current window and when it resets. Epsilon does not say which AI model wrote an answer. Purchase orders and corrections it suggests wait for you to press the button on the card, and reports show page by page with Export as PDF and Export as Excel.</p>
            </div>

            <div className="docs-step">
              <h4>Drafts</h4>
              <p>For admins, it can draft warehouses, payment methods, units of measure, categories and chart of accounts lines. A draft is a suggestion: Open in form fills the normal form, and nothing is saved until you check it and press Save. If an item with the same name already exists, you are told so, and in Settings that item opens instead.</p>
            </div>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>Each person can ask 8 questions a minute and 120 a day, and a workspace 400 a day. If it is busy, try again shortly. Tours and the checklist keep working either way.</p>
            </div>
          </article>
        )

      case 'chart-of-accounts':
        return (
          <article className="docs-article">
            <h1>Chart of Accounts (COA)</h1>
            <p>The COA is the backbone of your financial tracking. Before performing any transaction, you must define your accounts.</p>
            
            <h3>Account Categories</h3>
            <ul>
              <li><strong>Assets (1000-1999):</strong> Cash, Inventory, Receivables.</li>
              <li><strong>Liabilities (2000-2999):</strong> Payables, Loans, Taxes.</li>
              <li><strong>Equity (3000-3999):</strong> Capital, Retained Earnings.</li>
              <li><strong>Revenue (4000-4999):</strong> Sales, Service Income.</li>
              <li><strong>Expenses (5000-5999):</strong> Rent, Salary, Utilities.</li>
            </ul>

            <div className="docs-note">
              <h4>Setup Tip</h4>
              <p>We provide a standard COA template with operating accounts such as Cash, Bank, Inventory, Receivables, Payables, Salary Payable, Work in Progress Inventory, Production Variance, Revenue, and Cost of Sales.</p>
            </div>
          </article>
        )

      case 'account-mapping':
        return (
          <article className="docs-article">
            <h1>Account Mapping</h1>
            <p>Account mapping tells the system which GL account to use for automated operational activities.</p>
            
            <table className="docs-table">
              <thead>
                <tr>
                  <th>Operation</th>
                  <th>Required Map</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>POS Cash Sale</td>
                  <td>Debit Cash, Credit Sales Revenue</td>
                </tr>
                <tr>
                  <td>Payroll Payment</td>
                  <td>Debit Salary Expense, Credit Bank</td>
                </tr>
                <tr>
                  <td>Inventory Purchase</td>
                  <td>Debit Stock, Credit Accounts Payable</td>
                </tr>
                <tr>
                  <td>Production Consumption</td>
                  <td>Debit Work in Progress, Credit Inventory</td>
                </tr>
                <tr>
                  <td>Production Output</td>
                  <td>Debit Inventory, Credit Work in Progress</td>
                </tr>
              </tbody>
            </table>

            <div className="docs-note">
              <h4>Usage Gate</h4>
              <p>Operational pages that post financial activity are blocked until their required G/L links are configured. Core setup pages such as Settings, Journals & COA, Employees, Departments, and Positions remain available.</p>
            </div>
          </article>
        )

      case 'vat':
        return (
          <article className="docs-article">
            <h1>VAT</h1>
            <p>VAT is set up once and then worked out on every sale, purchase and expense. It is off until a workspace admin turns it on. Until then records carry no VAT, and turning it on never changes what is already posted. The rules follow the Nigeria Tax Act 2025 and the Nigeria Tax Administration Act 2025: 7.5% by default, prices that already include it unless you say otherwise, and a return every month.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Turn it on</h4>
              <p>A workspace admin opens Settings, VAT, and switches on Charge VAT. Enter the tax ID and business registration number, which print on every invoice and receipt, and the day VAT starts. It can be today or later, and tomorrow or later if something is already posted today without VAT. The page says so when the workspace looks like a small business that need not charge VAT, which is income of ₦50,000,000 or less in a year and fixed assets under ₦250,000,000, and never a business giving professional services.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Rates and accounts</h4>
              <p>The standard rate is 7.5%. Add another only if you need one. Sales with no product, such as rooms, rentals, folio charges, recurring bills, project work, school fees and medical services, each have their own VAT choice. VAT charged, VAT claimed back, VAT payable and the two kinds of VAT kept back each have an account. Left alone, the accounts are added to your chart of accounts.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Set many at once</h4>
              <p>Set VAT on many at once, on the VAT page, lists every expense account, product, customer and vendor with its VAT choice. Press Set up everything for me to fill in all that have none, or Set them up for me beside one list to look through the suggestions before saving. They follow the lists in the Act and are read from the names: rent, wages and bank interest exempt, medicines and basic food zero rated, most other things VAT inclusive. Choices already made are kept. In the list you can search, set all those shown to one answer, or change one at a time.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> One choice, shown everywhere</h4>
              <p>The choice is kept on the account, product, customer or vendor itself. You can also change it there: an account in Journals, Chart of accounts, a product in Inventory, and a customer or vendor in Customers and Vendors. Whichever page you use, the others show the same answer.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Products</h4>
              <p>Every product says how VAT works when it is sold: VAT inclusive (the price already has it), VAT exclusive (it is added to the price), zero rated, or exempt. It has to be chosen on a new product. It can be different when the product is bought. Products saved before VAT was set up count as inclusive, so their prices do not move. At the till, a VAT exclusive product shows and sells at its price with VAT added.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Customers and vendors</h4>
              <p>Each customer and vendor has a VAT choice too. As each product is set follows the product. Another choice is used instead of the product&apos;s, except that a zero rated or exempt product stays so for everyone. Turn on They keep back the VAT on our invoices for ministries, agencies and other appointed buyers. Turn on Keep back the VAT on their bills for a vendor with no Nigerian tax ID, or where your business was appointed to withhold.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> On documents</h4>
              <p>Quotes, orders, invoices and bills show the VAT of each line, and the amount before VAT, the VAT at each rate and the total. Nobody types the tax. A line with no product can say its own VAT. Receipts and customer bills at the till print the VAT and your tax ID. An invoice prints as a VAT invoice with both tax IDs.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">8</span> Purchases, expenses and assets</h4>
              <p>Choose the VAT as the vendor&apos;s own invoice shows it. VAT claimed back goes to its own account, so the cost of what you bought leaves it out. If part of what you sell is exempt, set the share you may claim; the rest stays in the cost. An expense or a bill line starts with the VAT of its expense account, and whoever enters it can choose another answer. Where the account has no choice, the usual answers on the VAT page are used, and for expenses that is no VAT until an admin changes it. An asset goes into the books without the VAT claimed back, and only that is depreciated. Selling an asset charges VAT, and the gain or loss leaves it out. Land and buildings are exempt.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">9</span> Credit notes</h4>
              <p>Open an invoice and press Credit note (post_credit_notes). Enter the quantity or the amount to take off each line, how much goes back into stock, and why. The income and its VAT come back on the accounts they went to. The invoice stays as it was. Invoices from Folios, School and Clinic are taken back in those modules, and one with retention on it is corrected on the next certificate.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">10</span> The monthly return</h4>
              <p>Open Journals, VAT. It adds up the month: sales at each rate, zero rated and exempt sales, VAT charged, VAT claimed back, and VAT customers kept back. Every record behind the figures is listed with its tax ID, and can be saved to Excel or PDF. Once the month has ended, send the return on the tax office&apos;s portal, then press File this month (file_vat_returns). Returns are filed in order, by the 21st of the next month, including months with nothing to report. A filed return keeps its figures. Anything posted into that month later joins the next return.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">11</span> Paying</h4>
              <p>Press Record the payment after filing. VAT kept back from vendors is paid separately, by the 14th. If you claimed more than you charged, the credit is carried to the next return.</p>
            </div>
            <div className="docs-note">
              <p><strong>Security.</strong> Only a workspace admin can change the set-up, and only through the VAT page: the general settings routes refuse it. Seeing the return needs Journals or Reports. Filing and paying need their own permission, and so do credit notes. The server works out every VAT figure itself and ignores one sent by the browser.</p>
              <p><strong>Limits.</strong> Nothing is sent to the tax office from here. The hotel tax and service charge set in Hotel front office are separate from VAT.</p>
            </div>
          </article>
        )

      case 'settings-guide':
        return (
          <article className="docs-article">
            <h1>Settings Masterclass</h1>
            <p>The settings page is the control room of your entire enterprise.</p>
            
            <h3>1. General Settings</h3>
            <p>Define your business hours, contact info, and base currency.</p>

            <h3>2. Warehouses & Locations</h3>
            <p>Create storage points. Inventory and POS both need these to track stock correctly.</p>

            <h3>3. Payment Methods & G/L Linking</h3>
            <p>Configure Cash, Bank Transfer, POS Terminals, and Online gateways. Critically, each payment method must be linked to a Cash/Bank account in your COA.</p>

            <h3>4. Taxes, Levies & Service Charges</h3>
            <p>VAT has its own section in Settings, described under VAT. Each product says whether its price includes VAT, has it added, or carries none. The hotel tax and service charge are set in Hotel front office.</p>
            
            <h3>5. POS & Terminal Configuration</h3>
            <p>Enable/Disable features like "Auto-Print", "Table Management", "Kitchen Display System", and "Negative Stock Sales".</p>

            <h3>6. UOM & Product Categories</h3>
            <p>Define Units of Measurement (e.g., Kg, Litre, Pcs) and group your products for easier reporting and filtering.</p>

            <h3>7. Offline Sync Password</h3>
            <p>In General Config, Offline Sync, an admin sets the password that people without full admin rights type to open the Offline Sync panel. Only a scrambled copy is kept, so it cannot be read back, only replaced or removed. With no password set, only admins can open the panel. Five wrong tries lock that person out for fifteen minutes.</p>

            <h3>8. Advanced Operational Linking</h3>
            <p>Map your operational activities to G/L accounts so the computed ledger can produce correct Trial Balance, Balance Sheet, Profit and Loss, ledgers, and dashboard summaries.</p>
          </article>
        )

      case 'accounting-operations':
        return (
          <article className="docs-article">
            <h1>Journals, Closings & Reports</h1>
            <p>The accounting module uses a computed-ledger design. Operational modules keep their own source records, manual journals stay in General Ledger entries, and reports read from the computed COA balances.</p>

            <h3>Daily Workflow</h3>
            <ol>
              <li><strong>Initialize COA:</strong> Use the predefined Chart of Accounts template or update your accounts before posting operations.</li>
              <li><strong>Configure G/L Links:</strong> In Settings, map each module to the accounts it affects. Payment methods use a separate G/L link from their bank/account number field.</li>
              <li><strong>Post Operations:</strong> Sales, POS, purchases, payroll, inventory, accommodations, assets, and expenses post their own source documents.</li>
              <li><strong>Use Journals for Adjustments:</strong> Manual journal entries should only be used for direct accounting adjustments not already represented by operational documents.</li>
              <li><strong>Review Reports:</strong> Trial Balance, Balance Sheet, Profit & Loss, and ledger drill-downs are generated from the computed COA view.</li>
            </ol>

            <h3>Closings</h3>
            <p>Closings store balances by date so the system does not recompute from the beginning every time. When reports start from a date with a prior closing, the engine uses that closing as opening balance and computes only the missing period. This whole toolbar (Journals &gt; COA) is collapsed by default and admin-only. Expand it with the arrow to reach any of the actions below.</p>

            <h3>Closing Action Buttons</h3>
            <ul>
              <li><strong>Build Monthly Closings:</strong> Builds every missing month-end closing, from the earliest posting through the currently selected period end, in one run. This is the normal way to create or catch up closings. It already covers whatever the current period needs, so there's no separate single-month "build" button.</li>
              <li><strong>Build Monthly + Ledgers:</strong> Same as above, and also stores raw ledger trace details in each snapshot for audit drill-down. Heavier to run, so use it when you need proof lines rather than for routine catch-up.</li>
              <li><strong>Confirm Closing:</strong> Marks a closing as reviewed while still allowing correction before final lock.</li>
              <li><strong>Lock Closing:</strong> Prevents normal recomputation of that period. Locked closings require admin override to change.</li>
              <li><strong>Rebuild Closing:</strong> Recomputes the latest closing from current operational and journal records.</li>
              <li><strong>Find Late Changes:</strong> Detects changed or backdated transactions that may affect old closings and queues those dates for review.</li>
              <li><strong>Review Queue:</strong> Opens the list of closing dates waiting to be reprocessed.</li>
              <li><strong>Run Queue:</strong> Processes queued closings that are not locked.</li>
              <li><strong>Admin Override Run:</strong> Allows an admin to process queued closings even when locked periods are involved. This only refreshes a cached closing snapshot from the real ledger. It never changes already-posted General Ledger entries.</li>
              <li><strong>Populate GL Backlog:</strong> Posts a real General Ledger entry for every existing historical Sales/Orders, Purchase, Inventory, Fixed Asset, and Business Partner record that doesn't have one yet, including Cost of Goods Sold from inventory-driven sales. Safe to run more than once: an already-posted record is detected and skipped, never duplicated. Shows live progress (which record type is currently being processed, a percentage bar, and posted/skipped/error counts), survives a page refresh mid-run, and can be stopped. A stop always finishes whatever record it's currently posting before it actually stops.</li>
              <li><strong>Migrate Old Desktop Data:</strong> Desktop app only, and only visible to the tenant's own super admin. The exact same operation as Populate GL Backlog, for a local install that was upgraded from a version of the app old enough to predate the accounting engine, where historical records were never posted to the General Ledger because that logic didn't exist yet when they were created. Not shown in the web version, since an online tenant's data never goes through that kind of version gap.</li>
            </ul>

            <h3>Ledger Drill-Down</h3>
            <p>Click any debit, credit, net, or report balance to view the source ledger lines behind the amount. If a balance came from a previous closing, the drill-down shows the current period lines available for that date range while the opening amount remains represented by the stored closing.</p>

            <div className="docs-note">
              <h4>Late Transactions</h4>
              <p>If a backdated purchase, asset, expense, payroll, or journal affects a prior closing, use the Journals page recompute tools to detect and reprocess affected closings. Locked closings require admin override.</p>
            </div>
          </article>
        )

      case 'billing-admin':
        return (
          <article className="docs-article">
            <h1>Billing & Central Admin</h1>
            <p>The platform separates tenant billing from central administration so each company sees its own subscriptions while the developer can monitor all tenants centrally.</p>

            <h3>Tenant Billing</h3>
            <ul>
              <li><strong>Settings Billing:</strong> Tenant admins can view subscription status, invoices, orders, payments, and Paystack checkout actions.</li>
              <li><strong>Expiry Banner:</strong> A top-layer warning appears before trial or subscription expiry and links directly to Billing.</li>
              <li><strong>Automatic Recovery:</strong> Pending Paystack orders can be verified again if a webhook or network callback was missed.</li>
            </ul>

            <h3>Central Admin</h3>
            <ul>
              <li><strong>Independent Portal:</strong> Central admin is accessed separately from tenant workspaces.</li>
              <li><strong>Approved Networks Only:</strong> The Central Admin page itself only opens from approved network addresses. From anywhere else it does not load at all, and the sign-in is refused too.</li>
              <li><strong>Tenant Control:</strong> Admins can inspect tenant usage, users, subscriptions, payments, orders, and activity.</li>
              <li><strong>Trial Controls:</strong> Trials can be started, extended, suspended, ended, or resumed for a tenant.</li>
              <li><strong>Payment Reconciliation:</strong> Central admin can trigger verification for pending orders that Paystack has already settled.</li>
            </ul>
          </article>
        )

      case 'logistics-expenses':
        return (
          <article className="docs-article">
            <h1>Delivery & Expenses</h1>
            <p>Manage the movement of goods and the outflow of petty cash efficiently.</p>
            
            <h3>Delivery Management</h3>
            <ul>
              <li><strong>Waybills:</strong> Generate waybills for outgoing stock to customers or other warehouses.</li>
              <li><strong>Driver Tracking:</strong> Assign drivers to delivery orders and track delivery status (Pending, In Transit, Delivered).</li>
              <li><strong>Shipping Costs:</strong> Automated calculation of delivery fees based on weight or distance.</li>
            </ul>

            <h3>Expense Management</h3>
            <p>Track all business expenditures that aren't inventory purchases.</p>
            <div className="docs-step">
              <h4>Voucher Creation</h4>
              <p>Create expense vouchers for rent, electricity, maintenance, etc. Each voucher requires a "Category" (Expense Account) and a "Payment Source" (Cash/Bank Account).</p>
            </div>
          </article>
        )

      case 'accommodation':
        return (
          <article className="docs-article">
            <h1>Accommodation & Room Management</h1>
            <p>Specifically designed for hotels and guest houses to manage bookings and room states.</p>
            
            <ul>
              <li><strong>Room Dashboard:</strong> Real-time view of room status (Available, Occupied, Dirty, Maintenance).</li>
              <li><strong>Check-in/Out:</strong> Capture guest details, duration of stay, and automated billing for room rates.</li>
              <li><strong>Housekeeping:</strong> Integrated alerts for housekeeping staff when a guest checks out.</li>
              <li><strong>Folios:</strong> Restaurant, bar and laundry charges for a guest go on a folio in the Folios module, which is kept apart from the booking.</li>
            </ul>

            <h3>Setting up rooms</h3>
            <p>Rooms are products in Inventory with the category &quot;room&quot;. Add that category in Settings, Product Categories first if it is missing. The number at the end of the product name is the room number, so name them like Room 101. Its sales price is the nightly rate.</p>
            <p>Each room needs its own revenue account link, and links are made only when Accounting Links is saved. After adding or renaming rooms, open Settings, Accounting Links, press Refresh Links, check the accounts under Accommodation Rooms and press Save Links. Until then, Accommodation shows that it needs setting up first, with &quot;No rooms yet&quot; under Account links to complete.</p>
          </article>
        )

      case 'folios':
        return (
          <article className="docs-article">
            <h1>Folios (open accounts)</h1>
            <p>A folio is an open account for a guest, patient, student, table tab or company. Charges collect on it until it is settled. Its number looks like FOL-000001.</p>
            <p>Folios is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Open a folio</h4>
              <p>Needs the Team Access permission Open, change and close folios. Choose who it is for and enter the name, plus a number the till can search by, such as a room, patient or table number. The choices are the ones your industry uses. You can also set a phone number, a credit limit (empty means no limit), the tills that may charge it (none ticked means any till) and, for a company folio, the company customer. Edit details changes these later.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Charge it</h4>
              <p>Needs Charge to folio, at the till and on the folio. Use Charge on the folio, or Charge to folio on the till's payment screen. At the till the cashier finds an open folio by number, name or room among those their sales point may charge. Part or all of the order goes on the folio and the rest can be paid any other way. The server checks the folio, the sales point, the limit and the permission again when the payment arrives, and tells the cashier why if it refuses. Cancelling the order takes the charge off the folio.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Take payment or move the balance</h4>
              <p>Take payment (Take payments on folios) can be split across up to ten payment methods. Every method except cash needs a receipt or reference, and a receipt already used elsewhere in the workspace is refused. Move balance (Move folio balances to another folio or a company) sends what is owed to another open folio, or to a company customer as a posted sales invoice paid like any other.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Close it</h4>
              <p>Close folio needs the balance at zero and no correction waiting. Open again reopens it. Nothing on a folio is ever deleted. Statement PDF downloads every line with the running balance.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Every folio action needs its own permission in Team Access, and the server checks it each time: Folios to see the page; Open, change and close folios; Charge to folio, which is also all a cashier needs for Charge to folio at the till; Take payments on folios; and Move folio balances. Deciding corrections needs a place on Approval Rules, Folios. Workspace admins have every permission, as in every module.</p>

            <h3>Ledger</h3>
            <p>A charge made in Folios posts Dr the folio receivable, Cr folio revenue. A till charge posts with the POS order: the part on the folio debits the folio receivable in place of cash. A payment posts Dr the payment method's account, Cr the folio receivable. The accounts are in Settings, Accounting Links, Folios. A line whose posting failed shows Not posted with the reason, and Post to ledger tries again.</p>

            <h3>Corrections</h3>
            <p>A wrong manual charge or payment is reversed by a correction line dated the day it is applied. Asking needs the permission that makes that kind of line: Charge to folio for a charge, Take payments on folios for a payment. Ask to correct sends it through Settings, Approval Rules, Folios, Correct folio lines. Nobody approves their own request. A till charge is corrected by cancelling the POS order, and a move to a company on the invoice it became.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>At the till, Charge to folio also works offline: it searches the open folios the till last loaded for that sales point, and the server checks the folio and its limit when the payment reaches it, holding it for review if either fails. The Folios page itself needs a connection, and folios are not sent to Business Central. Epsilon answers what folios are open and what each owes, within your own access.</p>
            </div>
          </article>
        )

      case 'front-office':
        return (
          <article className="docs-article">
            <h1>Hotel front office</h1>
            <p>Hotel front office runs reservations, check-in and check-out, night audit, housekeeping and hotel figures on top of Accommodation and Folios. A reservation number looks like RES-000001, a group GRP-000001 and a housekeeping task HK-000001. It is its own module, priced on its own in Central Admin, and needs Accommodation and Folios. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added. Bookings made in Accommodation keep working as they do, and their rooms show as taken on the room board, so no room is sold twice.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Setup</h4>
              <p>Setup is for workspace admins. Rooms are the products in the room category, as in Accommodation. A room type groups rooms and sets how many adults and children fit. Rate plans give the nightly rate for a room type: rack, corporate (for one company), seasonal (between two dates), weekday and weekend (Friday and Saturday nights at the weekend rate) and long stay (from a number of nights). The reservation takes the plan picked, and the nightly rates show before it is saved. Settings set the tax and service charge on each night, the check-in time, the cancellation and no-show fees (none, the first night, or a percentage of the stay, free when cancelled early enough), and the business day, which can be set only before the first night audit. Tax above 0 needs a tax account in Settings, Accounting Links, Front office first.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Reservations</h4>
              <p>New reservation (Team Access: Make, change and cancel reservations and take deposits; manage_reservations) takes the guest, room type, rate plan, dates, source, guarantee and, for a company stay, the company. More than one room makes a reservation per room in one group. A room can be given now or later with Give a room; a night already held by another stay or an Accommodation booking is refused. Take a deposit records money paid before arrival; it is held as a customer deposit until check-in. Cancel and No-show keep the fee the rules set from the deposit, never more than what is held, and Refund the deposit pays the rest back. No-show is only for arrivals on or before the business day. Change the rate (override_rate) asks for a rate other than the plan; it waits for Settings, Approval Rules, Hotel front office, Rate overrides, and nobody approves their own. Someone at the final rank has theirs applied at once. The Room board shows two weeks of rooms, and Week before and Week after move it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Check-in and the stay</h4>
              <p>Check in (check_in_out) needs a room and the guest&apos;s ID document and number, and records the keys given. A room out of order cannot be used. The folio opens for the stay and any deposit moves onto it. Add a charge puts laundry and other extras on the folio; the minibar can also be charged by housekeeping (manage_housekeeping). Charge to folio at the till lands on the same folio. The folio number opens the folio in Folios, and Back returns to the reservation.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Night audit</h4>
              <p>Night audit (run_night_audit) runs at the end of the business day. It lists arrivals not checked in and departures not checked out, then charges each in-house room night, with its tax and service charge, to the guest&apos;s folio and moves the business day on. It runs once per day, and every night is charged only once, even if it is run again after a stop. A night whose ledger entry failed is named so it can be posted from the folio.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Check-out</h4>
              <p>Check out (check_in_out) settles the folio. Split what is owed between payments by method and, for a company stay, the company, which is billed as an invoice to that customer. The parts must add up to what is owed. A folio in credit pays the guest back by the method chosen. The folio closes, the room turns dirty and a cleaning task is given. Download the bill gives the stay as a PDF, and the invoice number opens the invoice.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Housekeeping and reports</h4>
              <p>Housekeeping (manage_housekeeping) sets each room clean, inspected, dirty or out of order (which needs a reason and cannot be set on a room with a guest in it), gives tasks and marks them done, and records lost and found items until they are given back or disposed of. Reports show occupancy, average daily rate, revenue per available room, revenue by source, and arrivals and departures for the dates chosen, from the room nights night audit charged. Rooms out of order still count as available.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> The ledger</h4>
              <p>Set in Settings, Accounting Links, Front office. A deposit debits the payment account and credits Reservation Deposits (customer deposits by default). At check-in it moves onto the folio. A room night debits the folio receivable and credits Room Revenue (service sales by default), Service Charge and Tax on Rooms. A kept cancellation or no-show fee moves from Reservation Deposits to Cancellation and No-show Fees (penalty income by default). A refund reverses the deposit. Nothing is deleted: a cancelled stay keeps its record and its entries, and an entry that failed shows Post to ledger.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Hotel front office to see the page; Make, change and cancel reservations and take deposits; Check guests in and out and charge extras to their folio; Run night audit and mark no-shows; Set room states, give tasks, record lost property and charge the minibar; Ask for a rate other than the plan on a reservation; and a place on Approval Rules to decide rate changes. Setup is for workspace admins only. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and reservations, rooms, tasks and audits cannot be read or written through the general record routes. The server works out every rate, fee and total.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>Front office needs a connection; it does not work offline. Nothing new is sent to Business Central. Epsilon answers about reservations, who is in house, arrivals, departures and room states, within your own access.</p>
            </div>
          </article>
        )

      case 'kitchen':
        return (
          <article className="docs-article">
            <h1>Kitchen display and recipes</h1>
            <p>Kitchen display and recipes shows the till&apos;s orders by station, keeps recipes for dishes with what each costs, and records wastage. It is its own module, priced on its own in Central Admin, and needs POS and Inventory. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added. The till, its printed slips and its offline queue work as before.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> The display</h4>
              <p>Display (Team Access: Kitchen to watch; Use the kitchen display, kitchen_display, to move tickets) shows the orders of the last 18 hours that are not cancelled. A ticket is one order&apos;s dishes for one station, with the table or sales point, the order number, who took it and how long it has been in its state. Start cooking, Ready and Served move it on. A ticket waiting 20 minutes or more is outlined in red. Dishes added to an order after its ticket was moved bring it back to New, marked Added to since. The display refreshes every 15 seconds. With more than one station, each screen can show one station.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Stations</h4>
              <p>Stations (Set recipes and kitchen stations; manage_recipes) names each station, such as Kitchen, Grill or Bar, and the product categories it makes. Until stations are set, one Kitchen station shows the categories the kitchen store sells, the same split the kitchen slip uses.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Recipes</h4>
              <p>Recipes (manage_recipes) list what one portion of a dish uses. When a dish with a recipe leaves stock through the till or Delivery, the server first makes that many portions from the ingredients at the place it leaves from, then the sale takes the dish out as before. The sale is costed at what the ingredients cost, so cost of sales and food cost are real. If an ingredient is short, the sale stays on the till and is sent again by itself once the stock is there. A resent sale never takes ingredients twice. The till no longer refuses a dish with a recipe for having no stock of the dish itself. Portion cost, price and food cost percentage show from today&apos;s average costs. A recipe cannot use itself, a service, or a product with its own recipe; make that in Inventory, Production, and use it from stock. Change keeps the recipe it replaced, and Stop using turns a recipe off, after which sales take the dish itself out as before. Nothing is deleted.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Wastage</h4>
              <p>Wastage (Inventory&apos;s Adjustments or Write production orders permission) records food spoiled, dropped or sent back: what was wasted, how much, from where and why. A dish with a recipe is written off as its ingredients. It is sent to Inventory as a damage and loss note whose notes start with Kitchen wastage, and it waits for the approvers in Settings, Approval Rules, Inventory, damage and loss, as every write-off does.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> The ledger</h4>
              <p>Making portions at the moment of sale posts as production does: ingredients out of inventory and the dish in, through work in progress, which clears. The sale then posts its cost of sales at the recipe cost. Wastage posts as a damage and loss note when it is approved.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Kitchen to see the display; Use the kitchen display to move tickets; Set recipes and kitchen stations to see and change recipes, costs and stations. Wastage needs Inventory&apos;s permission and approvals. A till may read only which dishes have a recipe. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and recipes, tickets and stations cannot be read or written through the general record routes.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>The display and recipes need a connection; the till keeps working offline and its sales are made from their recipes when they reach the server. Nothing new is sent to Business Central. Epsilon answers which tickets are open and, for people who set recipes, what each dish costs.</p>
            </div>
          </article>
        )

      case 'controlled':
        return (
          <article className="docs-article">
            <h1>Controlled products</h1>
            <p>Controlled products marks the products that are sold only with a prescription, asks for it at the till, and keeps the controlled register. It is its own module, priced on its own in Central Admin, and needs POS and Inventory. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added. Products that are not marked sell as before.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Classes and marks</h4>
              <p>Classes (Mark controlled products and set register classes; manage_controlled) are the classes the register is kept by, such as Schedule 2. A class still on a product cannot be removed. Mark a product picks a product with stock (not a service), its class and why; Remove the mark takes it off, also with a reason. The product form in Inventory never changes the mark, so it cannot be cleared from there. The Changes tab lists every mark and class change with who and why. Nothing is deleted.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> At the till</h4>
              <p>Adding a controlled product to an order asks for the prescription number and prescriber, once per line; more of the same line is the same prescription. Without Sell controlled products (sell_controlled) the till refuses it. When the order reaches the server it is checked again: an order with a controlled line that has no prescription, or that someone without the permission added to, is refused and kept for review with the reason, like any other till refusal. Offline, the till uses the list it last loaded. Sales documents do not take controlled products, so they cannot be sold around the till.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> The register</h4>
              <p>Register (Controlled products, to see the page) lists every stock movement of the controlled products in the dates, oldest first: the date, product, class, movement (receipt, shipment, return, transfer, write-off and so on), place, quantity, who made it and who approved it, the document, and for a sale the prescription number and prescriber. The balance after each movement starts from the stock before the first date, and each product&apos;s balance at the end is listed under the table. Register PDF downloads what is shown in the shared PDF design. Up to 5,000 movements are shown at a time.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Controlled products to see the register; Mark controlled products and set register classes; Sell controlled products at the till, which till staff hold without the page. A till may read only which products are controlled. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and the classes and the record of changes cannot be read or written through the general record routes.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>Batches and expiry are not part of this module. Nothing new is sent to Business Central. Epsilon reads the register, within your own access.</p>
            </div>
          </article>
        )

      case 'forecourt':
        return (
          <article className="docs-article">
            <h1>Forecourt</h1>
            <p>Forecourt runs a fuel station: the meters of each nozzle, the dips of each tank, deliveries, prices, and what they say was sold. It is its own module, priced on its own in Central Admin, and needs POS and Inventory. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Set it up</h4>
              <p>On Setup (Set up Forecourt; manage_forecourt), add each tank with its fuel, the place in Inventory whose stock it holds, its capacity and its calibration table (one row a line, the dip then the litres; a dip between two rows is worked out from them). Use the place the till sells the fuel from, and a product whose stock unit is the litre. A tank with no table takes litres directly. Then add the pumps, then the nozzles, each with its pump, its tank and what its meter reads now. Once a tank has nozzles or dips its fuel and place stay as they are. Tanks, pumps and nozzles are stopped, never deleted. Set the meter is for one that was replaced or reset: it changes the reading and counts no litres.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Shifts</h4>
              <p>The attendant starts their usual POS session at the till. Then someone with record_meters presses Open a shift, picks the attendant and ticks their nozzles, with the reading of each. A nozzle is on one open shift at a time. If a meter moved since it was last read, only someone with Set up Forecourt can open the shift, with the reason. Pump tests are recorded on the shift as they happen, with the litres poured back, by someone other than the attendant (unless the attendant has Set up Forecourt). Close shift needs a reading for every nozzle. Litres sold are the difference of the readings less the tests, at the price of the moment. A meter that starts again from 0 is closed by ticking Rolled over, if its highest number is set. A closing reading typed wrongly can be corrected with a reason until the nozzle is read again, its tank is dipped or its fuel is rung up; the old reading stays in the history.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Against the till</h4>
              <p>A closed shift shows the litres by the meters beside the litres on the attendant&apos;s orders for that business day. Ring up the difference puts the missing litres on one completed cash order in the attendant&apos;s own session, at the prices they were sold at, and takes them out of stock at the tank&apos;s place. What the attendant owes then shows in the count when the session ends, with no second ledger. It is done once for a shift; if that order is cancelled at the till it can be done again. It needs the session still open and enough stock at the place. Expected cash is the value by the meters, less cards, transfers, vouchers, points, folios and fleet accounts, discounts and orders not paid. While the session is open it is shown only to people who may see open session sales, as at the till.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Dips and deliveries</h4>
              <p>Record a dip (record_dips) saves the level of a tank, and reads the meters selling from it at that moment. For a delivery, press Start a delivery and dip before unloading, then Second dip when it is done. Give the purchase number and the litres of it that went into this tank. The goods must be received in Purchase first; until then the delivery says Needs its purchase and can be linked later. One purchase can be split over several tanks, never past what it received. The delivery shows the litres by the dips, with what the nozzles sold meanwhile added back, and how much the purchase is short.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Wet stock</h4>
              <p>On Wet stock, press a tank to reconcile it up to its last dip: the opening dip, plus deliveries, less what the meters sold, against the closing dip. The next one starts where the last ended. The tolerance is a percentage of the litres sold with a least number of litres, both set under Setup; a variance outside it needs an explanation. Every variance goes to Settings, Approval Rules, Forecourt, Wet stock variances (approve_wetstock). Nobody approves their own below the final rank. At the final rank the variance goes into or out of stock at the tank&apos;s place on the day of the closing dip, and posts between inventory and the account chosen under Settings, Accounting Links, Forecourt (Inventory Adjustment unless changed). A closed accounting period refuses it. One turned down can be sent again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Prices</h4>
              <p>Change a price (manage_forecourt) takes effect when it is saved. Every meter selling that fuel is read as part of the change, so litres before it stay at the old price and litres after it are at the new one. It becomes the selling price of the product, so the tills use it once they load prices again. Every change is kept with its date, readings and who made it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Fleet</h4>
              <p>Fleet accounts are folios, so this part needs Folios. Open the customer a folio, then on Fleet (manage_forecourt) add its vehicles, with drivers and a limit a month for each. From then on every charge on that folio at the till names a vehicle, and a driver where it has any; the till finds the folio by its plate number too. The server checks the vehicle, the driver and what is left of the month&apos;s limit when the payment arrives, on top of the folio&apos;s own limit, and keeps a refused payment for review. A cancelled order gives its amount back. Statement of an account downloads the fills of the month, by vehicle and driver, as a PDF.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Forecourt to see the page; Set up Forecourt; record meter readings; record dips and deliveries; approve wet stock variances. Someone who only approves is sent the requests and nothing else. The till is sent only plates, drivers and folio numbers, and only for people with Charge to folio. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and none of these records can be read or written through the general record routes.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>Fleet statements are sent by themselves each month from Recurring billing, where the workspace has it. The page needs a connection; the till keeps selling offline as before. Price changes are not scheduled ahead, because the meters have to be read at the change. Nothing new is sent to Business Central. Epsilon reads tanks, shifts, deliveries, wet stock and prices, within your own access, and never gives expected cash.</p>
            </div>
          </article>
        )

      case 'cost-corrections':
        return (
          <article className="docs-article">
            <h1>Cost corrections</h1>
            <p>When a purchase, a freight bill or a vendor invoice is entered late, the sales and production after it were booked at a cost that has turned out wrong. The system corrects every one of them by itself. This is part of Inventory, for every workspace, and shows under Inventory, Cost corrections.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> What starts a correction</h4>
              <p>A purchase received with a date earlier than records already made for the same product, a purchase receipt reversed, landed cost posted or reversed, a vendor invoice that differs from the receipt, and till sales that arrive late from an offline till. Nobody has to notice it or start it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> When it runs</h4>
              <p>At once, when the late entry is saved. The instruction to correct is saved together with the entry, so if the server stops half way it continues when it is back, and nothing is posted twice.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> What it posts</h4>
              <p>For each product and day it works out what the sales, production, recipe dishes, losses, stock counts and transfers would have cost with the late entry in place, and posts only the difference. Goods made from a corrected product carry the change on to what was made and to its own sales. Customer returns follow the sale they came from. Each correcting entry is dated on the day of the records it corrects, so the profit of that day and month is right. It has a cost and no quantity. The records themselves are never changed or deleted.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Where it shows</h4>
              <p>In stock value, cost of sales, cost of production, the inventory ledger, the general ledger, and the reports and dashboards that read them. A production order shows its corrected cost, with the cost when it was posted beside it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Locked periods</h4>
              <p>A purchase dated in a locked period is refused. So is freight, landed cost, a vendor invoice&apos;s difference or a reversal that would change the cost of records in a locked period. The message names their dates, and nothing is posted. If none of the goods were sold or used before the period was locked, the entry goes through, because only open days change. A refused freight bill stays as an ordinary expense on its own date. A period cannot be locked while a correction inside it has not finished.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> If one stops</h4>
              <p>It is marked Stopped, with the reason. A workspace admin opens it and presses Run it again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Older records</h4>
              <p>Purchases entered late before 31 December 2026, when corrections became automatic, are not corrected by themselves. A workspace admin opens Inventory, Cost corrections and presses Check older records. It lists each late purchase and what correcting it would add to cost of sales, losses and stock counts. Checking posts nothing. Nothing is corrected twice. The server leaves out purchases a correction has covered, records whose cost was worked out again later with the purchase in it, and purchases corrected by a journal. A journal is matched by the purchase number in its words or by the exact amount, and is listed with the purchase it corrected. A journal that moved cost in or out of stock and fits no purchase is shown, so it can be reversed first if it was one of these. The server checks all of this again when the corrections are posted. Post these corrections then adds the entries, each on the day of the sale, production or other record it corrects, and never on another date. A locked period keeps the costs it was locked with, so records in one are left out. If a period is locked after the check, nothing is posted and the admin checks again.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Anyone with Inventory can see the corrections. Only a workspace admin can run one again, or check and post older records. The records are written by the server alone: they cannot be read or changed through the general record routes, by anyone.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>Late entries saved before 31 December 2026 are corrected only when an admin posts them. The cost price is the average of every purchase receipt, so a correction follows that average. A made product keeps the cost price typed on it for its next sales. A shortage already charged to a staff member keeps its amount, and the difference goes to the adjustment account. Freight typed as an ordinary expense, with no link to a purchase, stays an expense. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'landed-cost':
        return (
          <article className="docs-article">
            <h1>Landed cost and invoice matching</h1>
            <p>Landed cost puts freight, duty, clearing and handling on the goods they brought in, and checks each vendor invoice against the order and the receipt before it is paid. It needs Inventory, Purchases and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Add landed cost</h4>
              <p>Press Add landed cost (post_landed_cost). Choose a vendor bill already recorded, or record a new one there. Choose the received purchases it belongs to, one or several, and how to spread it: by value, by quantity, or by weight, with the weight of one unit of each product. Press Work it out to see each product&apos;s share and how much belongs to goods already sold or used. Then press Post landed cost.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> What posting does</h4>
              <p>The amount leaves the expense account of the bill and goes into stock, the product&apos;s average cost rises, and the share of goods already sold goes to cost of sales on the days they were sold. See Cost corrections. The vendor is still owed the bill. A bill can be spread in parts, never past its total.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Reverse it</h4>
              <p>Reverse takes the cost off the goods and back onto the bill, with a reason. A purchase with landed cost on it cannot have its receipt reversed until the landed cost is reversed.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Vendor invoices</h4>
              <p>Press Record a vendor invoice (match_vendor_invoice), choose the purchase, and enter the quantity and price on each line and any other charges. Check the invoice compares every line with what was ordered and received. One that matches is accepted, and the purchase owes the invoice total. A difference in price goes into the cost of the goods.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> One that does not match</h4>
              <p>It needs an explanation, and is held. Nothing can be paid on that purchase until it is decided under Settings, Approval Rules, Landed cost, Vendor invoices that do not match (approve_bill_mismatch). Nobody approves their own below the final rank. Declined, the purchase still owes what was received, and the corrected invoice can be recorded.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Settings</h4>
              <p>A workspace admin sets how far a quantity and a price may differ, in percent, and the most a whole invoice may differ by. Pay a purchase only once its vendor invoice is recorded is off unless turned on.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Seeing the page, posting landed cost, recording vendor invoices and approving a mismatch are separate permissions, checked on the server each time and again at approval. Someone who only approves sees the held invoices and nothing else. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. An invoice is matched to one purchase. A purchase received before its invoice, or with VAT on, is invoiced from Purchase with Record invoice, and one that does not match waits here the same way. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'recurring-billing':
        return (
          <article className="docs-article">
            <h1>Recurring billing and statements</h1>
            <p>Recurring billing raises the same invoices every period, such as rent, school fees and subscriptions, and sends customer statements and reminders. It needs Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> A billing schedule</h4>
              <p>Press New schedule (manage_billing_schedules). Give it a name, how often it bills (every week, month, 3 months, 6 months, year, or by term with your own dates), the day the first period starts, what each customer is billed, and the customers. Each customer can have a day they are billed from and until. Billing can start at most 31 days back.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Part periods</h4>
              <p>Someone who joins or leaves part way through a period pays for their days, unless Charge only the days in a part period is turned off.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Billing</h4>
              <p>Open the schedule to see who is billed next and how much. Bill now (run_billing) raises one invoice for each customer, posted that day. With Bill automatically on, invoices go out on their day by themselves. A customer is billed once for a period, whoever presses the button and however many times. One who cannot be billed, for example over their credit limit, is named with the reason, and is tried again next time.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Change, pause or end</h4>
              <p>A change applies from the next period. Once a schedule has billed, how often it bills and its first day stay as they are. Periods that pass while it is paused are billed when it resumes. Ending it needs a reason. Its invoices stay.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Statements</h4>
              <p>Under Statements choose a customer and dates: opening balance, every invoice, payment and credit note, closing balance, and how long the debt is owed. Download the PDF or email it. A fleet customer&apos;s statement also lists each fill-up by vehicle and driver. Several can be emailed at once.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Reminders</h4>
              <p>Late invoices lists what is past its due day. Send a reminder by hand, or turn on automatic reminders and choose the days, for example 1, 7 and 14 days late. Debts already older than the last of those days are not reminded when you turn it on. Last month&apos;s statements can also go out by themselves on a day you choose. A customer can be left out under Statements. Emails sent lists each email, who it went to and whether it was sent.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Seeing the page, setting up schedules and settings, and billing or emailing are separate permissions, checked on the server each time. Every route takes the workspace from the signed-in session. Each email is recorded before it is sent, so the same reminder cannot go out twice.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>Automatic billing, reminders and statements run on the hosted service, after 7 in the morning, Lagos time. Card payments are not taken by themselves. Emailed statements are in the email itself; the PDF is downloaded from the page. Invoices go to the tax authority through E-invoicing in the same way as any other sales invoice.</p>
            </div>
          </article>
        )

      case 'staff-debt':
        return (
          <article className="docs-article">
            <h1>Staff debt and shortage accounts</h1>
            <p>Staff debt decides what happens when something comes up short: a till session that closes below its sales, a stock count, or cash missing from a delivery run. On, the amount becomes a debt of the person responsible, recovered through Sales or taken from pay. Off, nobody is charged and the amount goes to an account. It is on until an admin switches it off, so a workspace that never opens the setting works as before.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Switching it</h4>
              <p>An admin opens Settings, Staff debt. Before it is switched off the page shows how much staff owe now and how many recoveries wait for approval. Debts from before stay in the records and the ledger, but they are hidden and are not recovered or taken from pay until it is switched on again. Pay slips already saved keep their figures, and pay carried over from an earlier month is still taken.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Choosing the accounts</h4>
              <p>Settings, Accounting Links, Shortages holds a default account and up to 20 others. People at the till see the account names only. A shortage can only be posted to an account on that list.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> At the end of a session</h4>
              <p>The review shows what the session is short by instead of a debt. The person ending it picks an account, or splits the amount over several, or leaves it for the Session Manager. The workspace can also have the Session Manager do it every time. Whether staff debt is on or off, a session that is short can only be ended with a note saying why. The note shows on the session in View reports, in Payment receipts (press the button in the Why column to read it in full) and its exports, on the sales day, on the Session Manager page, and in the description of the ledger entry the shortage or debt posts. A till that has not been updated yet can still end a session, which is then marked as having no note. Someone who may not pick the account sees only the one the shortage goes to. Anyone who is not an admin can have their counts checked twice, and repeated checks are held back for a few minutes, so the expected figure cannot be worked out by trying. Whoever starts the next Session Manager sees each short session with its account and can set or change it. A shortage nobody chose for goes to the default account when the sales day is posted. After that, a change posts an adjustment for the difference.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Sales days, stays, stock counts and delivery runs</h4>
              <p>On a line typed by hand, what was not paid goes to the account picked on the line. What a guest has not paid for a stay stays on the booking and is not charged to the clerk. A stock count is posted as an adjustment, and the short part can go to one of the shortage accounts. Missing cash on a delivery run goes to the account picked when the run is closed.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> What leaves the workspace</h4>
              <p>While it is off, the Debt recovery tab, the debt report, debt and recovery figures on the dashboard, recovery permissions and approvals, and the staff charge on a Business Central difference are not shown, and the server refuses each of them. A workspace whose industry has no till, stays or deliveries does not see staff debt figures at all.</p>
            </div>
          </article>
        )

      case 'delivery-runs':
        return (
          <article className="docs-article">
            <h1>Delivery runs</h1>
            <p>Delivery runs sends shipments and orders out with a driver and a vehicle, records proof at each stop, and counts the cash when the driver returns. It needs Inventory and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Plan a run</h4>
              <p>Press Plan a run (plan_runs). Choose the day, the driver from Employees and the vehicle, then tick the sales shipments it takes. A POS order is found by its number once it is marked delivered from stock. Put the stops in order, and change the address or phone of any of them. A shipment is on one open run at a time. Run sheet downloads the list as a PDF.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> On the road</h4>
              <p>The driver (drive_runs) opens the run on their phone, presses Start the run, and records each stop: everything delivered, some of it came back, or nothing delivered. A delivery needs the name of who took the goods and a signature, a photo, or both. Goods coming back need a reason. Money collected is recorded with how it was paid. When every stop is recorded, press I am back.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Count and close</h4>
              <p>Someone other than the driver (close_runs) counts the cash and ticks that they have the goods that came back. Closing puts those goods back into stock, lowers the order by them or gives a credit note where it was invoiced already, and records each payment on the customer&apos;s account.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Cash short</h4>
              <p>If less cash is counted than the driver recorded, the difference is shown, and once confirmed it becomes a debt of the driver, as a till shortage does. Where staff debt is switched off it goes to the shortage account picked when the run is closed.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> POS orders</h4>
              <p>A POS order that nobody paid and nobody took is cancelled. One that is paid, or was part returned, is finished at the till or in Returns, and the closed run lists what is left to do there.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Planning, driving and closing are separate permissions, checked on the server each time. A driver sees only their own runs. Proof is kept with the run and cannot be deleted, not even by the driver who took it. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>Recording a stop needs a signal; if it is lost the form keeps what was typed, and Save can be pressed again without recording it twice. Runs are not planned by map or distance, and vehicles are not followed. Damaged goods go back into stock and are written off in Inventory. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'cost-lines':
        return (
          <article className="docs-article">
            <h1>Cost lines</h1>
            <p>Cost lines are labels that follow money: a project, a site, a fund, a grant, a class or a ward. It needs Journals. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Types and values</h4>
              <p>Press Add a type (manage_cost_lines) and name it, such as Project or Fund. Then press Add a cost line to add its values, such as Lekki site, with a code and dates if you want them. A type can be left optional, or required on every cost or on the accounts you choose.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Tag a record</h4>
              <p>Expenses, vendor bills, purchases, sales documents, journal lines, assets, stock counts, damage, production, kitchen wastage and folio charges show one list for each type. Whoever may write the record may tag it. A record can carry one value of each type. The entries it posts carry the same cost lines, and so do its reversals and later cost corrections.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Split pay</h4>
              <p>Under Pay, press Split someone&apos;s pay. Choose an employee, the month it starts and the percentages. They have to add up to 100. Earlier months keep the split they had.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Close one</h4>
              <p>A closed cost line takes no new postings. What is already on it stays in the reports. It can be opened again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Reports</h4>
              <p>Profit and loss with a column for each cost line, a trial balance for one of them, and spending against its budget. Anything without a cost line shows as Not tagged, which includes everything posted before the module was added. Press a figure to see its entries, and download a PDF or Excel file. The general ledger can be filtered by cost line too.</p>
            </div>

            <h3>Who can do what</h3>
            <p>The reports need Reports, Journals or manage_cost_lines. Every save checks on the server that a cost line belongs to the workspace and is open. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Till sales are not tagged. Recurring billing invoices are not tagged by themselves. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'budgets':
        return (
          <article className="docs-article">
            <h1>Budgets</h1>
            <p>Budgets sets what may be spent on each account, and compares it with what was spent and what is on order. It needs Journals. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Write a budget</h4>
              <p>Press New budget (manage_budgets). Give it a name and dates, and choose whether amounts are set for each month, each quarter or periods of your own, such as school terms or a grant period. Add a line for each account, with a cost line where the workspace has Cost lines.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Get it approved</h4>
              <p>Send for approval passes it to the approvers under Settings, Approval Rules, Budgets (approve_budgets). They get an email. A budget checks nothing until it is approved. Nobody approves their own below the final rank.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Revise it</h4>
              <p>Press Revise to change the figures. The version in force stays until the new one is approved. Every version is kept, with who approved it and why it changed.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> When spending goes over</h4>
              <p>Each budget can only report it, warn, or stop it. It is checked when an expense, a vendor bill or a purchase order is saved, and again at approval. A warning can be read and the record saved. One that stops asks for a reason and sends a request to go over. Once that is approved, save the record again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Reports</h4>
              <p>Open a budget to see each line with its budget, what was spent, what is on order and what is left, by line or by period. On order means purchase orders not yet received. Press a figure to see the entries and orders behind it. Download it as a PDF or Excel file.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Reading needs Budgets or Reports. Writing and approving are separate permissions, checked on the server each time and again at approval. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Journals, payroll and asset purchases count as spending but are never stopped by a budget. Two people saving in the same instant can each pass the check. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'asset-care':
        return (
          <article className="docs-article">
            <h1>Asset custody and maintenance</h1>
            <p>Asset custody and maintenance records who has each asset, what its meter reads, and when it has to be serviced. It needs Assets. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Hand over an asset</h4>
              <p>Press Hand over an asset (assign_assets). Choose the asset, then the person, place or vehicle it goes to, the date, its condition and who received it, with a signature, a photo, or both. Handing it to someone else ends the earlier handover on that date.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Take it back</h4>
              <p>Press Take it back on the asset or in Handovers, and record its condition, where it goes now and proof if you want it. Every handover stays in the history of the asset.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Meter readings</h4>
              <p>Record kilometres or hours (assign_assets or manage_maintenance). A reading cannot be lower than the one before it, unless Meter replaced is ticked. A wrong reading is taken out with a reason. It stays in the list, marked void.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Service plans</h4>
              <p>Press New plan (manage_maintenance). Set how often it is done: by months or days, by meter, or both, whichever comes first. The Service plans tab lists what is overdue first, then what is due soon.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Work orders</h4>
              <p>Open one from a plan that is due, or for a repair. Add parts from stock, your own staff with their hours, and vendor bills, either already recorded or new. Press Finish when the work is done. The parts leave stock that day at their cost, posted to the account under Settings, Accounting Links, Assets, Repairs and Maintenance. The plan then counts from that day and reading. A finished work order can be opened again: its parts go back into stock.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> What it costs</h4>
              <p>Each work order and each asset shows the total of parts, staff hours and bills. The cost lines of the work order go on what it posts.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Seeing the page, handing assets over and running maintenance are separate permissions, checked on the server each time. A new vendor bill also needs Customers and Vendors. Signatures and photos cannot be deleted. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Staff hours are counted in the cost of the asset and post nothing, because Payroll already pays them. Nobody is emailed when a service is overdue. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'projects':
        return (
          <article className="docs-article">
            <h1>Projects and timesheets</h1>
            <p>Projects keeps each job with its people, tasks and milestones, the hours spent on it, what it cost and what was billed. It needs Cost lines and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Start a project</h4>
              <p>Press New project (manage_projects). Enter its name, client, manager, dates, people, milestones and how it is billed: by the hour, by milestone, a fixed fee, or not billed. A cost line is made with it, so expenses, bills, purchases and stock issues can carry the project. A budget can be drafted for it and is then approved in Budgets.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Move it along</h4>
              <p>A project is proposed, active, on hold or closed. Hours go on active projects only. Open it to change its state, add tasks, or mark a milestone done.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Log hours</h4>
              <p>Press Log hours (log_time). Pick the day, project, task and hours, and whether the client is billed for them. Send them now, or keep them and press Send for approval later. Your sign-in has to be on your employee record. A day holds up to 24 hours.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Approve hours</h4>
              <p>Hours to approve lists what was sent on projects you manage (approve_time). Approve them, or send them back with a reason. Nobody approves their own hours. Each approved hour costs what the person earns in HRM or Payroll. Only totals are shown, never the pay of one person.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Bill the client</h4>
              <p>Set rates under Rate cards: one usual rate, and one for each role that differs. Open a project and press Bill it (bill_projects). Approved billable hours, finished milestones or part of the fixed fee go on one invoice in Customers and Vendors. The same hours are never billed twice.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Reports</h4>
              <p>Project profit, how busy people were, work not billed yet, and overdue milestones, each as PDF or Excel.</p>
            </div>

            <h3>Who can do what</h3>
            <p>People see the projects they are on or manage. See every project (see_all_projects) opens the rest. Money shows to people who bill or see every project. The server applies all of this each time, and a project someone may not see answers as if it does not exist. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. The cost of hours is counted in the reports and posts nothing, because Payroll already pays those people. A posted invoice stays; put a mistake right with a journal. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'sites':
        return (
          <article className="docs-article">
            <h1>Construction sites</h1>
            <p>Construction sites runs the materials, crew, plant, subcontractors and certificates of each site, and compares cost with the bill of quantities. A site is a project with its own stock location. It needs Projects and timesheets, Inventory and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Start a site</h4>
              <p>Press New site (manage_sites). Enter the client, dates and people, the stock location it keeps its materials in, and the retention the client holds. Then open it and write its bill of quantities by hand or by pasting rows from Excel.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Materials</h4>
              <p>Ask for materials (request_materials) sends a requisition to its approvers, set under Settings, Approval Rules. The server checks again at approval. Once approved, press Send materials (record_site) to move them from a store to the site. They become a cost of the site when you press Record materials used. What is left goes back with Send materials back. A purchase number can be put on a requisition for goods that had to be bought.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Crew</h4>
              <p>Record crew each day: who worked, how much of the day, and on which item. A person can be on two sites in one day, up to one day in all. At the end of the month press Send a month to payroll (manage_sites). The days go to Attendance for approval, and the pay is shared between sites by days. Where HRM keeps attendance, a file to import there is downloaded instead.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Plant</h4>
              <p>Record plant with the hours it worked and what the site is charged for an hour. The charge goes on the site and comes off your plant costs. A meter reading can be saved to Asset custody and maintenance.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Subcontractors</h4>
              <p>Add a subcontract with its rates, retention and advance terms. Pay an advance, Measure work and Release retention each post a vendor bill. A measure takes the total done to date, then takes off retention and the advance being recovered.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Certificates</h4>
              <p>Open a site and press Make a certificate. Enter the work certified to date. An invoice is posted to the client for what is new, less retention and advance, and both show on the printed invoice. Bill an advance and Bill the retention post their own invoices.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Site diary</h4>
              <p>Write the diary with the weather, visitors, what happened and photos. Photos cannot be deleted.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">8</span> Reports</h4>
              <p>Profit of each site, retention and advances held and owed, and cost against every item of the bill of quantities.</p>
            </div>

            <h3>Who can do what</h3>
            <p>People see the sites they are on, unless they hold See every project. Asking, recording, approving and managing are separate permissions, checked on the server each time. Costs show to manage_sites only. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Crew have to be employees first. Work billed on a certificate cannot be taken out; the next certificate or a journal corrects it. Retention and advances sit with receivables and payables until accounts are chosen for them in Settings, Accounting Links. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'grants':
        return (
          <article className="docs-article">
            <h1>Grants and distributions</h1>
            <p>Grants and distributions keeps each grant with its donor, budget, money received and reports, and records what was given to the people it is for. It needs Cost lines, Budgets and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Add a grant</h4>
              <p>Press New grant (manage_grants). Enter the donor, amount, dates, whether it may be spent on anything, its tranches, the dates reports are due, and its budget. A cost line of type Grant and a budget that stops overspending are made with it. The budget is approved in Budgets.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Restricted accounts</h4>
              <p>Press Restricted accounts to choose the expense accounts that always have to name a grant. An expense, bill, purchase or payroll that uses one without a grant is refused.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Money received</h4>
              <p>Press Record money received. On an unrestricted grant it is income at once. On a restricted grant it waits in deferred income and moves to income as the grant is spent, once a day or when you press Move it now.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Going over</h4>
              <p>Spending that goes over a grant needs a reason and waits under requests. People with approve_grant_spend approve or refuse it, in the order set in Approval Rules.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Beneficiaries</h4>
              <p>Register one, or Bring in a list pasted from Excel (run_distributions).</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Distributions</h4>
              <p>Press Record a distribution. Choose the grant, the programme, what was given from stock or in cash, and tick who received it. Goods leave stock at their cost on that day. The register downloads with a space for each signature. A wrong one is taken back with a reason and stays in the list.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Donor report</h4>
              <p>Open a grant and press Donor report. It shows spending against the budget, money received, where the money stands, assets bought and distributions for the dates you choose, as PDF or Excel. Mark each report as sent to clear it from the late list.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Managing grants, running distributions and approving spending are separate permissions, checked on the server each time and again at approval. Beneficiary records show only to people with this module, and Epsilon is never given their names. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Amounts are in the currency of the workspace. A cash distribution is one total and does not pay each person. Deferred income sits with customer deposits until an account is chosen in Settings, Accounting Links. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'fleet':
        return (
          <article className="docs-article">
            <h1>Fleet and haulage</h1>
            <p>Fleet and haulage keeps vehicles, drivers and their papers, trips and the cash drivers carry, fuel, and what each trip earns. It needs Assets, Asset custody and maintenance, and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Vehicles and drivers</h4>
              <p>Add a vehicle picks an asset and adds its plate number, capacity, tank and papers with the date each runs out. Add a driver picks an employee and adds the licence. An email goes to the people who manage the fleet before a paper runs out (manage_fleet sets how many days ahead).</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Routes and rates</h4>
              <p>Add a route with its distance, the allowance of the driver, and the rate: for a trip, a tonne or a kilometre. A client can have a rate of its own.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Run a trip</h4>
              <p>Press Plan a trip (run_trips) with the vehicle, driver, route, client, cargo and waybill. Then press It has left, and It is delivered with who received it, the odometer and photos of the signed waybill.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> The cash of the driver</h4>
              <p>Give cash records an advance, which the driver owes until the trip is settled. Settle the cash enters what was spent and brought back. Any difference stays on the driver until it is paid back, or written off by someone with manage_fleet.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Fuel</h4>
              <p>Log fuel (log_fuel): from your own store, bought and paid for, on a vendor bill, or from the cash the driver carries. Kilometres to a litre are worked out between two full tanks. The odometer goes to Asset custody and maintenance.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Bill haulage</h4>
              <p>Bill one trip, or choose all the trips of a client in a period and press Bill haulage (bill_trips). One invoice is posted in Customers and Vendors. A trip is billed once.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Reports</h4>
              <p>Profit by trip, vehicle and route, kilometres to a litre, and cash differences by driver.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Managing, running trips, logging fuel and billing are separate permissions, checked on the server each time. What trips earn shows to manage_fleet and bill_trips only. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection, and there is no live tracking. Repairs come from Asset custody and maintenance and count in the profit of a vehicle, never in one trip. Fuel from your own store is counted in litres, so its product has to be kept in litres. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'farm':
        return (
          <article className="docs-article">
            <h1>Farm</h1>
            <p>Farm keeps fields and pens, crop and livestock cycles that gather their cost, and harvests that go into stock at that cost. It needs Inventory and Cost lines. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Fields and pens</h4>
              <p>Press Add a field or pen (manage_farm). Enter its kind, hectares, and the stock location it uses.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Start a cycle</h4>
              <p>Press Start a cycle. Choose crop, livestock or fish, where it is, its dates, and what it produces with the quantity you expect. Where it produces more than one product, say what share of the cost each carries. A cost line is made with it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Record inputs and hours</h4>
              <p>Record inputs (record_farm) takes seed, fertiliser, feed or medication out of stock and puts its cost on the cycle. Animals taken from stock join the batch. Record hours adds labour and machine time at the rates in Settings. Expenses and bills tagged with the cycle join its cost too.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Harvest</h4>
              <p>Press Record a harvest. The goods go into stock at what the cycle has cost for that much of the expected quantity. Tick the last harvest and it takes all the cost left for that product.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Livestock register</h4>
              <p>Record births, deaths, moves between batches and counts. Animals moved to another batch take their share of the cost. Deaths leave it with the rest of the batch, unless someone with manage_farm writes it off as a loss.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Close a cycle</h4>
              <p>Press Close when nothing more will come. Cost that no harvest carried goes to production variance. It can be opened again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Reports</h4>
              <p>Cost by cycle, yield a hectare, and margin by product.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Recording and managing are separate permissions, checked on the server each time. Taking back a harvest or hours needs manage_farm. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Animals are counted by batch. Hours go on the cycle against the account under Settings, Accounting Links, Work orders and farm cycles, because Payroll already posts the pay. A harvest cannot be taken back once it was sold. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'manufacturing':
        return (
          <article className="docs-article">
            <h1>Work orders and material planning</h1>
            <p>Work orders and material planning keeps versions of what goes into each product, runs work orders from materials to finished goods, and plans what to make and buy. It needs Inventory. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Work centres and settings</h4>
              <p>Press New work centre (manage_boms) and set what an hour of labour and of overhead costs there. Settings holds how many days ahead to plan, and whether output waits for a quality check and where.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Bills of materials</h4>
              <p>Press New bill of materials. List the materials for one batch with their waste, the hours and the expected scrap. A draft can change. Put it in use and it stays as it is; make a new version from it to change anything. Bring from Inventory copies the ones written there.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Run a work order</h4>
              <p>Press New work order (run_work_orders), then Release it, which fixes the version and the standard cost. Issue materials takes them from stock. Using more than planned needs a reason. Hours adds labour and overhead. Return materials puts back what was not used.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Receive output</h4>
              <p>Receive output can be done in parts. Enter the good ones and what was scrapped, with why. The goods go into stock at what they cost so far. Tick Nothing more is coming on the last one.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Quality check</h4>
              <p>Where the setting is on, output waits in its own location and cannot be sold. Someone with pass_quality passes it on to its location, or fails it, which writes it off as damaged.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Close</h4>
              <p>Press Close. The difference between what the order took in and what its output carried goes to production variance. Someone with manage_boms can open it again.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Plan materials</h4>
              <p>Press Plan materials (plan_materials). It compares open sales orders and restock levels with stock, purchases on the way and open work orders, through every level of the bills of materials. Make work orders from the plan, or enter the number of the purchase you raised for the rest.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">8</span> Reports</h4>
              <p>Actual against standard cost, cost and yield by product, and scrap by reason, for work orders closed in the dates you choose.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Writing bills of materials, running work orders, passing quality and planning are separate permissions, checked on the server each time. Costs show to manage_boms and plan_materials only. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Purchases are raised in Purchase. A bill of materials brought here is changed here from then on. Output that was sold cannot be taken back. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'school':
        return (
          <article className="docs-article">
            <h1>School</h1>
            <p>School keeps students and their guardians, terms and classes, fees, attendance, marks and report cards. It needs Customers and Vendors and Recurring billing. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Set it up</h4>
              <p>Everything is under Classes and terms (manage_students). Settings holds the tests and exams with their marks, the grade bands and the pass mark. Add the terms of the session with their dates, then the classes and arms with their subjects and who teaches each one.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Students and guardians</h4>
              <p>Add a guardian, then press New application for the student (manage_students). An application is offered a place or turned down, then the student is enrolled. A guardian becomes a customer in Customers and Vendors, so bills, payments and statements are theirs. A sponsor can pay part of the fees. A student who leaves is marked as left; the record stays.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Fees</h4>
              <p>Press Set fees for the classes and term (manage_fees), with extras that only some students take. Then press Bill a class, check the list and post it. Charge a student covers anything else, such as an excursion. Each guardian gets one invoice for each student. Billing the class again only bills students who joined since.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Discounts and scholarships</h4>
              <p>Ask for a percentage or an amount, for one term or all of them, with a reason (manage_fees). Someone with approve_discounts decides, and it goes through Settings, Approval Rules. The server checks again at approval. One approved after billing can be taken off the bill already posted.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Payments</h4>
              <p>Press Take a payment and choose the guardian. It settles the oldest bill first unless you name one, and a receipt is made in Customers and Vendors. Statements, reminders and the overdue list of Recurring billing work on school bills too. A bill posted by mistake is reversed with a reason and stays on the list.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Attendance and marks</h4>
              <p>In Class work, teachers with record_grades mark attendance and enter marks for the classes and subjects they teach. A day or a term that has not started cannot be filled in. Marks lock when the report cards are made.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Report cards and promotion</h4>
              <p>Make the report cards of a class when all marks are in, and print one or the whole class in one file. Reopening them needs a reason. At the end of the session, press Promote on a class to move students up, let some repeat, or mark the last class as graduated. The next session has to be set up first.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">8</span> Reports</h4>
              <p>Fee collection by class and term, who still owes, discounts given, attendance and results, each as PDF or Excel. Fees show in the profit and loss, and a budget can be compared with them in Budgets.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Students, fees, marks and approving discounts are separate permissions, checked on the server each time. A teacher sees only the classes they teach, and no fees. Someone who only approves discounts sees only those. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection. Posted bills and payments are not deleted; they are reversed. Guardians have no sign-in of their own. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'clinic':
        return (
          <article className="docs-article">
            <h1>Clinic</h1>
            <p>Clinic runs patients, appointments, visits, the pharmacy, laboratory and imaging, wards, billing and claims to health schemes. It needs Folios, Inventory and Customers and Vendors. It is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Set it up</h4>
              <p>Under Services and schemes, add what you charge for with its department and price, and the wards and beds under Wards (manage_clinic). Settings holds the consent wording and how many years a record stays in use. Add health schemes with their agreed prices, what the patient pays, and what is not covered (manage_claims). Drugs are priced in Inventory.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Register and book</h4>
              <p>Register a patient with their next of kin, who pays, and their consent (register_patients). The wording they agreed to is kept with its version. Book appointments with a day, a time and who they will see.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> A visit</h4>
              <p>Check a patient in, and the consultation goes on a folio. Tests, drugs, procedures and nights in bed are added to it as they happen.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> The clinical record</h4>
              <p>People with clinical_notes or prescribe open it from the patient or the visit. It holds allergies, vital signs, notes, diagnoses, prescriptions and tests. Nothing is erased. A correction needs a reason and the first entry stays, marked.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">5</span> Pharmacy</h4>
              <p>Open a prescription and press Dispense (dispense). It can be given in parts. The drugs leave the stock location you choose and go on the bill. Controlled drugs need the controlled products permission and go in that register. Drugs that come back return to stock and come off the bill.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">6</span> Laboratory and imaging</h4>
              <p>Open a request and enter the finding, the measurements and pictures (lab_results). Correcting a result keeps the earlier one. A test that was not done is cancelled and comes off the bill.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">7</span> Wards</h4>
              <p>Admit a patient to a free bed, move or discharge them (admit_discharge). Nights are charged at the price of each bed. A bed holds one patient at a time.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">8</span> Bill and claim</h4>
              <p>Bill the visit when it is over. The patient owes their part, and an invoice goes to the company or scheme for the rest. Put the billed visits of a scheme on one claim (manage_claims), print it and mark it sent. Record what they refused, which is written off or goes to the patient, and what they paid.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">9</span> Consumables</h4>
              <p>Record gloves, syringes and other things a department used up. The cost goes on that department.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">10</span> Reports</h4>
              <p>Revenue by department, payer and service, claims outstanding, consumables by department, visits and bed use, each as PDF or Excel.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Health records open only to people given a clinical permission. Reception, billing and managers see visits and charges, and never notes, diagnoses or results. Every opening and printing of a record is logged with who and when, and nobody can change that log. Someone with manage_clinic reviews it each month under Who opened records. A record past its years in use needs a reason to open. A claim lists services and never a diagnosis. Workspace admins hold every permission, so give the admin role with care. Every route takes the workspace from the signed-in session.</p>

            <div className="docs-note">
              <h4>Limits</h4>
              <p>The page needs a connection, and health records are never kept on the device. Posted charges are taken back with a reason and stay on the list. Patients have no sign-in of their own. Claims are printed and sent by you. Nothing is sent to Business Central.</p>
            </div>
          </article>
        )

      case 'returns':
        return (
          <article className="docs-article">
            <h1>Returns, loyalty and vouchers</h1>
            <p>Returns, loyalty and vouchers covers goods brought back against a till receipt, refunds, gift vouchers and loyalty points. A return number looks like RET-000001, a voucher VCH-000001 and a loyalty account LOY-000001. It is its own module, priced on its own in Central Admin, and works with POS. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Make a return</h4>
              <p>New return on the Returns page, or Return items on a paid order in the till&apos;s All orders, starts from the order number on the receipt. Only paid orders can have returns. Each product shows what was sold and what can still come back: what was delivered, less what earlier returns took. Enter the quantity per product, whether it goes back to stock or is written off as damaged, and why it came back. The server works out the refund from the price on the order, after any promotion, and never lets refunds come to more than the order. Refund by a method the order was paid with (anything but cash needs a reference), or as store credit, which is a voucher with its own code. Cash is paid out of a till with an open session, picked on the return, and comes off what that session is expected to hold; if that till has closed by the time the refund is approved, Finish asks for another open till. A refund above the amount set in Returns, Settings waits for approval in Settings, Approval Rules, Returns, Refunds on returns, and the approvers get an email. 0 means every refund waits. Someone at the final rank has theirs approved at once. Once approved, the goods go back to the sales point they left or onto a damage line, the store credit is issued, points the order earned on the refunded part come off the customer&apos;s account, and the refund posts. A paid order with returns cannot be cancelled. Return note PDF downloads the return, and the order number opens the order at the till.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> The ledger</h4>
              <p>Ledger, set in Settings, Accounting Links, Returns: goods back to stock reverse the sale and its cost as a sales return does, and damaged goods go to damage and loss. The refund debits Refunds (product sales by default) and credits the payment method&apos;s account, or Voucher Liability for store credit. Selling a voucher debits each payment account and credits Voucher Liability (customer deposits by default). A till payment by voucher debits Voucher Liability. Points a sale earns are owed to the customer from then on: their value is debited to Loyalty Points Given (product sales by default) and credited to Loyalty Points Owed (customer deposits by default). Paying with points debits Loyalty Points Owed, and points a return takes back reverse what was given. Nothing is deleted. A voucher whose posting failed shows Post to ledger, and a return that could not finish shows Finish.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> Gift vouchers</h4>
              <p>Sell a voucher: the value, an optional name, phone and expiry date, and how it was paid, split across methods if needed. The code shows once and Voucher slip PDF prints it. Sell a voucher at the till does the same and puts the money into the seller&apos;s own open session, so that session expects it when it is counted. Whoever has the code can spend it, so only people who sell vouchers see whole codes; others see the last four characters. At the till, Pay with a voucher takes the code, shows what is left on it and pays part or all of the bill. The server takes the amount off the voucher when the payment arrives, so one voucher cannot be spent twice. Cancelling a paid order gives the voucher back.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> Loyalty points</h4>
              <p>Turn loyalty on in Returns, Settings and set what is spent for one point and what one point is worth when paying, which cannot be more than what is spent to earn it. At the till, Loyalty customer finds the customer by phone number, or has them join with their name. The sale earns points on what was not paid by voucher or points, and the customer can pay with points they have. A return takes back points earned on the refunded part, and a cancelled order takes back what it earned and gives back what it used. The Loyalty tab lists the customers; Change edits a name or phone number, or closes an account. Change points adds or takes off points by hand with a reason; it posts their value between the two loyalty accounts and never takes an account below zero.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Returns to see the page; Make returns and refunds against till receipts; Sell gift vouchers; Set the loyalty rules and change loyalty accounts; and a place on Approval Rules to decide refunds. The refund amount that needs approval is set by admins and those who configure approvals. Anyone at the till can take a voucher or points, as they can take cash. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and returns, vouchers and loyalty accounts cannot be read or written through the general record routes. The till sends only the code or the points to use; the server works out every amount.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>Vouchers and points need a connection at the till, since a balance cannot be checked offline. Nothing new is sent to Business Central. Epsilon answers about returns, voucher balances and loyalty points, within your own access, and never repeats a whole voucher code to someone who may not see it.</p>
            </div>
          </article>
        )

      case 'price-lists':
        return (
          <article className="docs-article">
            <h1>Price lists and promotions</h1>
            <p>Price lists set the price of products for chosen customers, customer groups or sales points, on the till, on Sales documents or both. Promotions run at the till. A list number looks like PL-000001, a promotion PRM-000001 and a pricing request PRQ-000001. Price lists is its own module, priced on its own in Central Admin. A workspace gets it when it is added to its modules, or for the length of a free trial when its industry uses it; every other workspace sees no change until it is added.</p>

            <div className="docs-step">
              <h4><span className="docs-step-number">1</span> Make a price list</h4>
              <p>New price list: name it, choose who it is for (customers, customer groups or sales points), where it is used (Till, Sales documents or both), optional start and end dates, and one line per product with the price, the quantity it starts from and an optional floor. A second line for the same product from a higher quantity is a quantity break. The floor is the lowest anyone may sell it for. When more than one list fits, a customer list wins over a group list, a group list over a sales point list, and within one kind the lowest price wins. A product on no list keeps its own price (the VIP price at a VIP sales point). Customer groups put many company customers under one list; a customer sits in one group at a time. Archive takes a list or group out of use and Use again brings it back. A line taken off a list is kept on record, and every change is in the list&apos;s history. Price list PDF downloads the prices.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">2</span> Run promotions</h4>
              <p>Promotions run at the till, on Sales documents or both, as ticked under Runs on (promotions made before that run at the till only): buy and get (buy a number of one product, get a number of the same or another product free or at a percentage off), a percentage off one product category, or a timed price for one product. Each can run between dates, on chosen days, between two times on five-minute steps (a window can run past midnight) and at chosen sales points (none ticked means every till, and on Sales documents every place a line is sold from). A line gets the single best promotion. End it stops a promotion and Run again restarts it.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">3</span> At the till</h4>
              <p>At the till, each line is priced from the list for that sales point and quantity, then the promotion is taken off its line total. The order and receipt show the list and promotion. The till keeps the last prices it loaded for when it is offline. Change price on an order line shows only to people with Override prices; it never goes below the floor, and a changed line gets no promotion. When the payment reaches the server, every line is worked out again, and an order that comes to less than its lists and promotions give, or was changed by someone without Override prices, is refused with the reason. Change order on a placed order takes the current prices. Order Delivery is not affected.</p>
            </div>
            <div className="docs-step">
              <h4><span className="docs-step-number">4</span> On Sales documents</h4>
              <p>On a Sales quote, order or invoice, a product takes the customer&apos;s list price (customer, then group, then the line&apos;s sales point) until someone types a price, and the list price shows under the unit price. A promotion that runs on Sales documents fills the line discount and names itself under it, worked out on the list price at the document date; that discount needs no Override prices, and a discount typed by hand stays as typed. In a workspace with Price lists, a price below the list price (or below the product&apos;s own price when no list fits) needs Override prices. Below the floor, an invoice is refused, and a quote or order is saved waiting for pricing approval in Settings, Approval Rules, Price lists, Sales prices below the floor. Why the lower price goes to the approvers. A waiting or turned-down order cannot be shipped or invoiced. Someone at the final rank who saves it has it approved at once, and an order made from an approved quote at the same prices needs no second approval. The Pricing approvals tab lists the requests, and the request number on a document opens it.</p>
            </div>

            <h3>Who can do what</h3>
            <p>Each feature needs its own permission in Team Access, checked on the server each time: Price lists to see the page; Create and change price lists; Create, change and end promotions; Override prices; and a place on Approval Rules to decide pricing requests. Only people who set lists or may override prices see floors. Workspace admins and holders of all have every permission, as in every module. Every route takes the workspace from the signed-in session, and lists, lines, promotions, groups and requests cannot be read or written through the general record routes. Nothing is deleted.</p>

            <div className="docs-note">
              <h4>Not yet</h4>
              <p>Nothing new is sent to Business Central. Epsilon answers what a product sells for to a customer or at a sales point, and which lists and promotions are in use, within your own access.</p>
            </div>
          </article>
        )

      case 'org-structure':
        return (
          <article className="docs-article">
            <h1>Org Structure (HR)</h1>
            <p>Define the hierarchy of your company to manage permissions and reporting.</p>
            
            <h3>Departments</h3>
            <p>Group employees by function (e.g., Accounts, Operations, Kitchen).</p>

            <h3>Positions</h3>
            <p>Name the job roles. Pay is kept on each employee, so two people in one position can earn differently.</p>
          </article>
        )

      case 'user-management':
        return (
          <article className="docs-article">
            <h1>User Management</h1>
            <p>Control who has access to what within your workspace.</p>
            
            <div className="docs-step">
              <h4>Role-Based Access (RBAC)</h4>
              <p>Assign specific permissions to users. A "Cashier" role may only see the POS, while an "Accountant" sees the General Ledger.</p>
            </div>

            <div className="docs-note">
              <h4>Security Tip</h4>
              <p>Always use the "Least Privilege" principle: only give users access to the specific modules they need for their daily tasks.</p>
            </div>

            <div className="docs-step">
              <h4>Session Manager Access</h4>
              <p>Starting and ending the day-level Session Manager doesn't have to go through an admin. Grant an employee the dedicated Session Manager permission and they can open and close it themselves. This is narrower than full session access, so it won't also expose warehouse purchase categories or other broader session-area data.</p>
            </div>
          </article>
        )

      case 'attendance-payroll':
        return (
          <article className="docs-article">
            <h1>Attendance & Payroll</h1>
            <p>The integrated HR engine automates salary computation based on real-world data.</p>
            
            <h3>Attendance Flow</h3>
            <ol>
              <li>Employees clock in/out via terminal or mobile.</li>
              <li>Late comings and early departures are logged.</li>
              <li>The system calculates "Billable Hours" based on attendance logs.</li>
            </ol>

            <h3>Payroll Computation</h3>
            <p>At the end of the month, the Payroll engine combines Base Salary, Attendance bonuses, and Tax deductions to generate automated payslips.</p>
          </article>
        )

      case 'hrm':
        return (
          <article className="docs-article">
            <h1>HRM Module</h1>
            <p>HRM is the advanced HR module. A workspace uses either basic HR or HRM. On a workspace moved to HRM, each HRM page you hold is listed in the sidebar under People, in place of the basic HR pages.</p>

            <h3>Access inside HRM</h3>
            <ul>
              <li><strong>Templates:</strong> HR super admin, HR admin, Finance manager, Department manager, Store manager and Employee, plus any the workspace makes.</li>
              <li><strong>Permission matrix:</strong> under Templates, every permission against every template with a tick box in each cell. An HR super admin changes them there and saves them all at once.</li>
              <li><strong>Locations:</strong> department and store managers see and act only for staff at their own work locations.</li>
              <li><strong>Safeguards:</strong> only an HR super admin makes another, nobody changes their own access, a workplace network list and two-step sign-in can be required, and every change is in the audit log.</li>
              <li><strong>Sign-in import:</strong> a spreadsheet of staff numbers, templates and locations gives or changes many sign-ins at once, under the same rules as giving them one by one.</li>
              <li><strong>Two-step devices:</strong> an HR super admin sees who has an authenticator and removes a lost phone with their own password. That person's sessions end and they set up a new one.</li>
              <li><strong>Security:</strong> failed sign-ins for your workspace, and addresses you block. A block stops your staff signing in from that address and never affects other workspaces. The owner can always sign in.</li>
            </ul>

            <h3>Employees and lists</h3>
            <ul>
              <li><strong>Lists:</strong> departments, positions, work locations, levels, housing cost levels, banks, document types, leave types and public holidays. An entry in use is archived, never deleted.</li>
              <li><strong>Starting entries:</strong> banks with their transfer codes, the usual leave types and about forty document types come filled in. Public holidays show a year at a time and fill in from the calendar, Eids and Easter included; the Islamic dates can move by a day once the Federal Government announces them.</li>
              <li><strong>Records:</strong> placement, employment, bank and guarantor details, import and export in one shape, exits with a type, date and reason, appraisals and documents.</li>
              <li><strong>Sign-ins:</strong> staff are emailed a single-use link to choose their own password. Their staff number is their sign-in ID.</li>
              <li><strong>Across everyone:</strong> Documents picks out expired and soon-to-expire papers, and Appraisals picks out overdue reviews.</li>
              <li><strong>Exits:</strong> an exit recorded by mistake can be undone with a reason. It stays in the person's exit history.</li>
            </ul>

            <h3>Attendance</h3>
            <ul>
              <li><strong>Imports:</strong> a clock file is opened in your browser, matched by biometric ID or staff number, and checked before anything is saved. Locations without a clock import a monthly summary instead.</li>
              <li><strong>How a day counts:</strong> hours from the first to the last punch give a full, three-quarter or half day. Grace, single punches, below-half days, lateness and leaving early each have a monthly allowance, after which a penalty rule you choose applies.</li>
              <li><strong>Off days and holidays:</strong> working either is recorded. A public holiday is never an absence, and a whole year of holidays can be added at once.</li>
              <li><strong>Records:</strong> each upload keeps the settings it was counted with. Fixes need a reason, approval follows your Approval Rules, and nothing is deleted.</li>
            </ul>

            <h3>Salary and tax</h3>
            <p>A monthly gross is split into basic, housing, transport, utility, self maintenance, medical and other by rules HR sets. Every change is a new salary history row with pension, rent relief, taxable income, PAYE and net pay stored on it. PAYE follows the tax bands tier by tier, and anyone in HRM can see the working for any figure.</p>

            <h3>Leave</h3>
            <p>Staff ask for leave from My HR. A request goes to their department manager, then the store manager, then HR, skipping a stage nobody holds. Nobody decides their own, and approved leave is counted in attendance, paid or unpaid. The Approvals tab gathers the leave and loans waiting on you in one place.</p>

            <h3>Payroll and payslips</h3>
            <ul>
              <li><strong>Runs:</strong> HR generates a month from salaries, approved attendance and leave, allowances, loan instalments, shortages and debts carried from the month before. Finance reviews it and an HR super admin gives final approval. An approved run is locked and goes into the accounts.</li>
              <li><strong>Payslips:</strong> one PDF per person, opened on the run or emailed in batches with the progress shown. A payslip already sent is not sent twice. The Payslips view finds anyone's payslip across months without opening the run.</li>
              <li><strong>Yearly allowances:</strong> one paid outside payroll is recorded so no run pays it again. A run's payment never changes.</li>
              <li><strong>Pension and exports:</strong> a pension report by month, location, department or person, and bank, PAYE and pension schedules for each run.</li>
              <li><strong>Before HRM:</strong> basic Payroll's saved slips stay readable and print as the same payslip.</li>
            </ul>

            <h3>Loans</h3>
            <p>Loans and salary advances go from the store manager to finance to the HR super admin. The payout goes into the accounts, and each approved payroll run takes the monthly instalment until the loan is repaid.</p>

            <h3>My HR and the dashboard</h3>
            <p>Staff see their own record, payslips, attendance, leave, loans and pension, and nothing of anyone else's. An owner or admin whose sign-in is not linked to an employee record sees how to link it: put the sign-in in the Email ID of their own record. HR and finance land on a dashboard of staff, attendance, leave, pay and loans; managers see their own locations.</p>

            <h3>Asking Epsilon</h3>
            <p>On a workspace moved to HRM, Epsilon reads a month of HRM attendance and the payroll runs and lines, and can explain how one payslip was worked out. It answers with the asker's own HRM access: staff hear only about their own month and approved payslips, managers only about staff at their locations, and the workplace network list still applies.</p>

            <h3>Moving to HRM</h3>
            <p>An admin starts the move in Settings, Billing. The check lists what carries over and changes nothing. The move needs the admin's password, keeps a copy of every employee record, carries each salary and each unpaid debt over, and pays by the same rule as basic Payroll, so nobody's pay changes until HR changes a setting. It cannot be undone.</p>
          </article>
        )

      case 'pos-ops':
        return (
          <article className="docs-article">
            <h1>POS Operations</h1>
            <p>The high-performance terminal designed for speed and reliability.</p>
            
            <ul>
              <li><strong>Table Management:</strong> Track open orders by table number or room.</li>
              <li><strong>Kitchen Prints:</strong> Auto-send orders to the kitchen/bar printers.</li>
              <li><strong>Split Billing:</strong> Allow customers to pay separately for a shared order.</li>
              <li><strong>Offline Mode:</strong> Continue sales even if the internet goes down. Data syncs when back online.</li>
              <li><strong>Offline Sync panel:</strong> Lists the changes a device has not sent yet, with the reason for any the server refused, and sends them on request. The menu entry shows for people with POS or Delivery and for admins with every permission. Admins open it directly. Anyone else needs the Offline Sync password, which an admin sets in Settings, General Config, Offline Sync. Changes are sent by themselves either way.</li>
            </ul>

            <h3>Receipt designs</h3>
            <p>A workspace admin sets how the payment receipt, customer bill and, where food is served, the kitchen and bar slips print in Settings, Receipts: the logo, which details show, the header and footer, the tax line, paper width and copies. The preview changes as you edit, but the tills keep printing the last saved design until Save receipt designs is pressed. Until a design is saved, each slip prints the defaults the page shows. The logo is fetched when the till opens, so the first slip prints with it.</p>
          </article>
        )

      case 'inventory':
        return (
          <article className="docs-article">
            <h1>Inventory Management</h1>
            <p>Keep track of every item across all your warehouses.</p>
            
            <h3>Key Concepts</h3>
            <ul>
              <li><strong>Stock In/Out:</strong> Manual adjustments for breakage or opening stock.</li>
              <li><strong>Internal Transfers:</strong> Moving items from a Main Store to a specific POS Outlet.</li>
              <li><strong>Reorder Levels:</strong> Automated alerts when stock is running low.</li>
            </ul>

            <h3>Counting stock</h3>
            <p>Staff who only count stock see the products and type what they counted, with at least one photo. They are not shown what the records expect, the difference or any shortage charge, and they cannot export the count, so a count cannot be bent to match the records. Admins and people who hold Inventory see the figures and can export them.</p>
            <p>The same figures stay hidden everywhere else. Someone without Inventory or the reviewer permission who reaches count records from POS, Sales or Delivery gets the counted quantities and any shortage charged to them, and a sales session's reconciliation summary is left out. Totals across records, and searches on the figures, are refused for them.</p>

            <h3>Stock trail</h3>
            <p>Every transfer order, stock adjustment, damage and loss note, and production, assembly or disassembly order keeps a stock trail, and so does each place on a count report from Reconciliation. It records what each product held at each place when the request was sent for approval (or when the count was saved), at each approval and at the moment it posted, each with its date and time to the second. For production it covers the product made and every component; for a transfer, both places.</p>
            <p>Between those times the trail adds up the other stock entries that changed the figures, such as sales, receipts and other transfers, so the change from the request to the posting can be followed entry by entry. Show each entry lists them with their time, reference and who made them. Anyone who can see the record can see its trail. Records from before the trail was kept say Not recorded.</p>
          </article>
        )

      case 'production-orders':
        return (
          <article className="docs-article">
            <h1>Production, Assembly & Deassembly</h1>
            <p>Production operations are designed to use the same inventory transaction source of truth as purchases, transfers, POS shipments, and adjustments.</p>

            <h3>How Posting Works</h3>
            <ul>
              <li><strong>Bill of Materials:</strong> Define finished goods and their component inputs.</li>
              <li><strong>Consumption:</strong> Components issued into production debit Work in Progress and credit Inventory.</li>
              <li><strong>Output:</strong> Finished goods received from production debit Inventory and credit Work in Progress.</li>
              <li><strong>Variance:</strong> Any production difference posts to Production Variance and clears against WIP.</li>
              <li><strong>Average Cost:</strong> Affected products can be recalculated after posting so inventory valuation remains aligned.</li>
            </ul>

            <div className="docs-note">
              <h4>Accounting Requirement</h4>
              <p>Inventory, Work in Progress, Cost of Sales, Inventory Adjustment, and Production Variance accounts must be linked before production-heavy inventory workflows are used.</p>
            </div>
          </article>
        )

      case 'assets':
        return (
          <article className="docs-article">
            <h1>Asset Management</h1>
            <p>The Asset module manages fixed assets from acquisition to depreciation and disposal, while the accounting engine reflects every posted asset movement in the COA.</p>

            <h3>Asset Setup</h3>
            <ol>
              <li><strong>Configure G/L Links:</strong> In Settings Accounting Links, map Fixed Asset, Accumulated Depreciation, Depreciation Expense, Asset Payable, Disposal Gain, and Disposal Loss.</li>
              <li><strong>Create Asset Groups:</strong> Define groups such as Buildings, Furniture, Equipment, or Vehicles. Each group can carry default useful life, residual rate, and depreciation type.</li>
              <li><strong>Choose Depreciation Type:</strong> Supported types include Straight Line, Reducing Balance, Manual Only, and No Depreciation.</li>
              <li><strong>Register Assets:</strong> Add acquisition cost, supplier, custodian, location, purchase date, payment status, payment method, and paid amount.</li>
              <li><strong>Post the Asset:</strong> Posting debits the fixed asset account and credits either payment method cash/bank or asset payable for unpaid balances.</li>
            </ol>

            <h3>Buying Through Orders</h3>
            <p>A workspace admin turns this on under Settings, Purchases, Assets. Until then an asset is entered straight into the register, received and invoiced together. Once it is on, Assets has an Orders tab.</p>
            <ol>
              <li><strong>Ask for an asset:</strong> Anyone with Assets says what it is needed for, how many, and the price expected. It goes for approval under the same rule as booking an asset. One turned down can be changed and sent again.</li>
              <li><strong>Order it (order_assets):</strong> Choose the vendor and the day it should arrive. The rest of an order that is not coming can be closed with a reason.</li>
              <li><strong>Receive (receive_assets):</strong> In full or in parts. Each asset enters the register and the books at the cost expected, against goods received and not invoiced. Alike items, such as 40 chairs, can be kept as one record.</li>
              <li><strong>Record the invoice (invoice_assets):</strong> It gives the actual cost, the VAT to claim and what is owed. Delivery, duty and installation can be added to the cost of the assets. One invoice can cover several assets, or only some of them.</li>
              <li><strong>Pay it:</strong> In full or in parts, from the order or under Customers and Vendors.</li>
              <li><strong>Put into use:</strong> Set the day, the place and who looks after it. Depreciation starts the month after.</li>
            </ol>
            <p>Whoever received an asset cannot invoice it unless they may do both steps (receive_and_invoice_assets). When the invoice differs from the cost expected, depreciation already charged is corrected on its own dates, and so is the gain or loss if the asset was already sold. An invoice that would change a locked period this way is refused. The Expected cost column shows what has no invoice yet.</p>

            <h3>Depreciation</h3>
            <p>Manual depreciation posts a selected amount for one asset. Automatic depreciation processes all active assets due up to the selected date. Straight Line spreads depreciable value across useful life. Reducing Balance applies the annual depreciation rate monthly to the net book value.</p>

            <h3>Disposal</h3>
            <p>Disposal clears the asset cost, clears accumulated depreciation, records sale proceeds when applicable, and posts the resulting gain or loss to the configured G/L accounts. Where VAT is on, the buyer is charged VAT on the sale, and the gain or loss leaves it out.</p>

            <div className="docs-note">
              <h4>Accounting Impact</h4>
              <p>Asset records are not converted into manual journals. They remain operational source documents and are read by the accounting engine alongside inventory, sales, payroll, purchases, expenses, and manual journals.</p>
            </div>
          </article>
        )

      case 'sales-purchase':
        return (
          <article className="docs-article">
            <h1>Sales & Purchases</h1>
            <p>Comprehensive tracking of your business commerce.</p>
            
            <h3>Sales Ledger</h3>
            <p>Automatic logging of all revenue generated through POS and Invoice modules.</p>

            <h3>Purchase orders</h3>
            <p>Order from vendors, receive the goods, record the invoice and pay it. Each can be done in parts.</p>
            <p><strong>Order and approve.</strong> Press New purchase, fill in the vendor and the products, and record it. It goes to the approvers set in Settings, Approval Rules. Once approved it waits for its goods.</p>
            <p><strong>Receive in parts.</strong> Open it and press Receive goods. Enter what arrived. Keep the rest on order moves what did not come to a new order numbered after the first, such as PUR-12-2, to be received when it arrives. Close order ends one whose goods are not coming. It stays on record and can be opened again.</p>
            <p><strong>One step or two.</strong> A workspace admin chooses under Settings, Purchases. In one step, receiving the goods also records what is owed, as it always has. In two steps, the goods come in at the cost expected and wait on the account for goods received and not invoiced. Nothing is owed until the vendor&apos;s invoice is recorded. Products must be received before they can be invoiced. Services and other costs that are not stock go straight on a vendor bill under Customers and Vendors.</p>
            <p><strong>Record the invoice.</strong> Press Record invoice on a received purchase. Enter the number and date on the invoice, and change the quantities and amounts to what it says. An invoice can cover part of the goods, or several purchases from the same vendor, and can carry other charges. It becomes a vendor bill, with its VAT claimed on the invoice&apos;s own day. Where the workspace has Landed cost, an invoice that does not match the order needs a reason and waits for approval there.</p>
            <p><strong>Who may do each step.</strong> Under Team Access: receive_goods receives, invoice_purchases records invoices for goods someone else received, and receive_and_invoice lets the same person do both for the same goods. Without the last one, two people take part. Admins may do both. With two steps off, everyone with Purchase does both, as before. Purchases from before this existed show as received and invoiced together by whoever received them.</p>
            <p><strong>Pay in parts.</strong> A purchase received and invoiced together is paid with Pay vendor. One invoiced in its own step is paid with Pay invoice, once for each invoice. Either can be paid in several payments, and what is still owed shows until it is settled.</p>
            <p><strong>Expected cost.</strong> Goods with no invoice yet stand at the cost expected, and so does whatever was sold, used or written off from them. Inventory, Purchases, the dashboard, Reports, the profit and loss, Kitchen and the industry modules show that part as Expected cost. When the invoice says something else, the difference is posted on those same records, each on its own day, and listed under Inventory, Cost corrections. VAT does not change with it, because VAT follows the invoice.</p>
            <p><strong>Reverse.</strong> Reverse invoice, with a reason, puts the goods back to waiting for an invoice. An invoice with a payment on it cannot be reversed. A receipt is reversed only when none of it is invoiced. Nothing is deleted.</p>
            <p><strong>Limits.</strong> An invoice whose difference would change the cost of records in a locked period is refused. The pages need a connection. Nothing is sent to Business Central.</p>

            <h3>Customer credit limits</h3>
            <p>A workspace admin turns on the customer funds check in Settings, Customer credit. It is off until turned on, and the Credit limits tab under Customers and Vendors shows whether it is on. While it is on, a sales order, a shipment or an invoice is refused when the customer has not paid in enough to cover it. What they have paid, less what they were invoiced, less what is promised to their other open sales orders, must cover the document, and the message says how much is missing. Quotes are not checked.</p>
            <p>A customer with a credit limit may go short by up to that amount, and what they already owe uses it up. Anyone with Customers and Vendors can ask for a limit, for one customer or several at once, or ask for credit to be turned off. Requests go up the ranks set on Settings, Approval Rules, Customers &amp; Vendors, and a limit changes only at the final approval. Approvers need the Approve customer credit limits permission on Team Access.</p>
            <p>Someone who approves at the final rank sets a limit directly: their buttons say Set credit limits, Set a limit or Change the credit limit, the note is optional, and the limit applies as soon as they save. It is still kept with the other requests, approved by them. Everyone else sends a request. While the check is on, the Customers list has a Credit limit column, and each customer's panel shows their limit with a button to set it or ask for it.</p>
          </article>
        )

      default:
        return (
          <article className="docs-article">
            <h1>Welcome to the Knowledge Base</h1>
            <p>Select a topic from the sidebar to view detailed guides and best practices for managing your Enterprise Compute workspace.</p>
            
            {/* Buttons, so the topics can be reached and opened from the keyboard.
                Naming the articles tells the reader which group holds what they want. */}
            <div className="sp-help-grid docs-topics">
              {sections.map((s) => (
                <button key={s.id} type="button" className="sp-help-card" onClick={() => { setActiveTab(s.topics[0].id); window.scrollTo(0, 0) }}>
                  <span className="docs-topic-head"><span className="docs-topic-icon" aria-hidden="true">{s.icon}</span>{s.title}</span>
                  <span className="docs-topic-list">{s.topics.map((t) => t.title).join(', ')}</span>
                  <span className="docs-topic-open">Open {s.topics.length} {s.topics.length === 1 ? 'article' : 'articles'} <span aria-hidden="true">&rsaquo;</span></span>
                </button>
              ))}
            </div>
          </article>
        )
    }
  }

  return (
    <PageShell
      title="Documentation | Enterprise Compute"
      description="Setup, configuration and module reference for Enterprise Compute: authentication, onboarding, chart of accounts, HR and payroll, commerce and point of sale."
      breadcrumbs={[{ name: 'Home', to: '/' }, { name: 'Documentation' }]}
      subnavTitle="Documentation"
      subnavCta={{ label: 'Help centre', to: '/help' }}
    >
      <div className="docs-layout">
        <select
          className="docs-mobile-nav"
          value={activeTab}
          onChange={(e) => { setActiveTab(e.target.value); window.scrollTo(0, 0) }}
          aria-label="Jump to documentation topic"
        >
          {sections.map((section) => (
            <optgroup key={section.id} label={section.title}>
              {section.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>{topic.title}</option>
              ))}
            </optgroup>
          ))}
        </select>

        <aside className="docs-sidebar">
          {sections.map((section) => (
            <div key={section.id} className="docs-nav-group">
              <h4>{section.title}</h4>
              {section.topics.map((topic) => (
                <a 
                  key={topic.id}
                  href={`#${topic.id}`}
                  className={`docs-nav-item ${activeTab === topic.id ? 'active' : ''}`}
                  onClick={(e) => {
                    e.preventDefault()
                    setActiveTab(topic.id)
                    window.scrollTo(0, 0)
                  }}
                >
                  {topic.title}
                </a>
              ))}
            </div>
          ))}
        </aside>

        <div className="docs-content">
          {renderContent()}
        </div>
      </div>
    </PageShell>
  )
}

export default DocsPage
