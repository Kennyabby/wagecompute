// The step-by-step tours, one per module.
//
// A step points at a part of the screen in one of two ways:
// - a CSS selector string, for parts with a stable class or attribute;
// - { text, within, kind }: the first visible control whose label starts with
//   `text`, so a tour follows the words the person actually sees, and keeps
//   working when the layout around them changes.
// A step whose part is not on screen (hidden by permissions, an empty list)
// is left out of that run. A step with no target is shown in the middle;
// give it onlyIf (same form as a target) when it talks about something only
// some people can see, so it is left out for everyone else.
//
// Raise a tour's `version` when it changes enough to be worth seeing again:
// everyone who finished or skipped an older version is offered it once more.
//
// Every change to a screen gets a step here. A new part of a screen gets a
// new step; a part that now looks or works differently gets its step's body
// rewritten and its `rev` raised (rev: 2, 3, ...). Either way, people who
// can use that part and have not been shown the new step get a short "New
// for you" offer on that screen (GuideContext.js), while people whose
// permissions hide it never hear of it. Steps someone was shown stay
// remembered for good, so a permission taken away and given back does not
// bring them round again. Mark steps whose part only shows when there is
// data (a row's Edit button) with `data: true`, so new records do not
// look like a new feature.
// The server only accepts the area keys listed in setupGuide.js (AREAS).

export const AREA_NAMES = {
    dashboard: 'Dashboard', journals: 'Journals & Chart of Accounts', employees: 'Employees',
    departments: 'Departments', positions: 'Positions', attendance: 'Attendance', payroll: 'Payroll',
    hrm: 'HRM', inventory: 'Inventory', assets: 'Assets', sales: 'Sales',
    'business-partners': 'Customers & Vendors', pos: 'Point of Sale', delivery: 'Order Delivery',
    accommodations: 'Accommodation', folios: 'Folios', 'price-lists': 'Price lists', returns: 'Returns', 'front-office': 'Hotel front office', kitchen: 'Kitchen', controlled: 'Controlled products', forecourt: 'Forecourt', 'landed-cost': 'Landed cost', 'recurring-billing': 'Recurring billing', 'delivery-runs': 'Delivery runs', 'cost-lines': 'Cost lines', budgets: 'Budgets', 'asset-care': 'Asset custody and maintenance', projects: 'Projects and timesheets', sites: 'Construction sites', grants: 'Grants and distributions', fleet: 'Fleet and haulage', farm: 'Farm', manufacturing: 'Work orders and material planning', school: 'School', clinic: 'Clinic', purchase: 'Purchases', expenses: 'Expenses',
    'business-central': 'Business Central', settings: 'Settings', setup: 'Getting set up',
    'hrm-me': 'My HR', 'hrm-employees': 'HRM Employees', 'hrm-lists': 'HR lists', 'hrm-attendance': 'HRM Attendance',
    'hrm-approvals': 'HRM Approvals', 'hrm-leave': 'Leave', 'hrm-payroll': 'HRM Payroll', 'hrm-loans': 'Loans',
    'hrm-salary': 'Salary and tax', 'hrm-access': 'HR access',
    'bc-transactions': 'BC Transactions', 'bc-reports': 'BC Reports', 'bc-bank': 'BC Bank statements', 'bc-einvoice': 'BC E-Invoicing',
    'bc-changes': 'BC Changes', 'bc-accountability': 'BC Accountability', 'bc-data': 'BC Data sync', 'bc-connection': 'BC Connection', 'bc-access': 'BC Access',
    epsilon: 'Epsilon AI chat',
}

const visible = (el) => !!el && el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"], [hidden], .guide-panel, .guide-tour')
const words = (el) => (el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase()

/** The element a step points at, or null when it is not on screen. */
export const findTarget = (target) => {
    if (!target) return null
    if (typeof target === 'string') {
        return [...document.querySelectorAll(target)].find(visible) || null
    }
    const scope = target.within ? document.querySelector(target.within) : document
    if (!scope) return null
    const want = String(target.text).toLowerCase()
    const kinds = target.kind || 'button, [role=tab], a, h1, h2, h3, label, th, summary'
    // whole: the label itself, or the label and a count such as "Products (12)",
    // so a tab called Sales is not taken for one called Sales amount.
    const fits = target.whole
        ? (have) => have === want || (have.startsWith(`${want} (`) && have.endsWith(')'))
        : (have) => have.startsWith(want)
    return [...scope.querySelectorAll(kinds)].find((el) => visible(el) && fits(words(el))) || null
}

// Short helpers so each tour reads as the screen does.
const tab = (text, within = '.mainview') => ({ text, within, kind: '[role=tab], .ux-tabs button', whole: true })
const button = (text, within = '.mainview') => ({ text, within, kind: 'button, a' })
const heading = (text, within = '.mainview') => ({ text, within, kind: 'h1, h2, h3' })
const field = (text, within = '.mainview') => ({ text, within, kind: 'label' })
// A page's own title. A tour with `page` only starts when it is on screen, so
// someone sent to another page for lack of access is not toured this one.
const pageTitle = (text, whole = true) => ({ text, within: '.mainview', kind: 'h1, h2', whole })

// Steps inside a tab. The tour opens the tab before each of them, so Back
// and Next always land on the right one. When the tab is not there for this
// person, the whole group is passed over together. Nest inTab for sub-tabs:
// the outer tab is opened first.
const inTab = (text, steps, within = '.mainview') => steps.map((step) => ({
    section: step.section || text,
    ...step,
    open: [tab(text, within), ...(step.open ? [].concat(step.open) : [])],
}))

// Steps inside a section opened by a button rather than a tab, such as the
// parts of Settings. Opening one only changes the view.
const inSection = (text, steps, within = '.mainview') => steps.map((step) => ({
    section: step.section || text,
    ...step,
    open: [{ text, within, kind: 'button', whole: true }, ...(step.open ? [].concat(step.open) : [])],
}))

// Steps inside the Month-end closing card. Its Show the tools button reads
// Hide the tools once open, so it is found by its place, not its words.
const closingTools = (steps) => steps.map((step) => ({ section: 'Month-end closing', ...step, open: ['.jx-closing button[aria-expanded]'] }))

// The Offline Sync window. Its parts are taught when someone opens it from a
// POS or Delivery page; the store and cache views are for full admins only.
const offlineSync = [
    { target: 'button[data-nav="offline-sync"]', title: 'Offline Sync', body: 'When the connection drops, sales, sessions and table changes are kept on this device and sent once it is back. The number on Offline Sync in the side menu counts what has not gone yet. Press it to see them.' },
    { target: '.offline-dialog .offline-stats', section: 'Offline Sync', title: 'Waiting to send', body: 'How many changes are waiting, how many the server refused, the oldest one and whether you are online. Press Send now to send them straight away. A refused row shows its reason, such as a closed session, and sending again will not help until that is dealt with.' },
    { target: tab('Saved on this device', '.offline-dialog'), section: 'Offline Sync', title: 'Saved on this device', body: 'The orders, sessions, tables and stock movements POS keeps on this device so it can work offline.' },
    { target: tab('App cache', '.offline-dialog'), section: 'Offline Sync', title: 'App cache', body: 'The lists kept on this device so pages open quickly, with when each was last refreshed.' },
]

/** What a step is remembered by once someone has been shown it. */
export const stepKey = (step) => {
    const key = step.id || [step.section || '', step.title].join('|')
    return step.rev ? `${key}@${step.rev}` : key
}

// The side menu's Guide button. Every tour ends on it so people know where
// to find the tour again after skipping it.
const guideButton = {
    // Shared by every tour, so it never counts as a reason to start one.
    common: true,
    target: { text: 'Guide', within: '.nav-foot', kind: 'button' },
    title: 'Come back to this any time',
    body: 'Press Guide to take this tour again, see what is left to set up, or ask Epsilon AI (Tour and Guide) about this screen.',
}

export const TOURS = {
    dashboard: {
        version: 2,
        steps: [
            {
                title: 'Welcome to your dashboard',
                body: 'This screen brings together sales, stock, purchases and expenses for the dates you pick.\nUse Next and Back to move through the tour, or Skip tour to close it. You can take it again from Guide and tours in the side menu.',
            },
            { target: 'nav.nav-list', title: 'Your modules', body: 'Every module you can open is in the side menu. Press one to go to it. What you see depends on your plan and your permissions.' },
            { target: '.demo-bar', title: 'See any industry', body: 'Press Choose industry to open a workspace set up for a shop, a clinic, a farm or any other industry, with its own menu, dashboard and settings and sample records in it.\nThe first time, press Fill with sample records and wait until it says Ready. Start over clears one and fills it again.' },
            { target: button('Today'), title: 'Choose the period', body: 'Press Today, Yesterday, Last 7 days, This month or another button and every figure on the page changes to that period.' },
            { target: field('From'), title: 'Your own dates', body: 'For any other period, type a From and a To date and press Apply dates.' },
            { target: field('Location'), title: 'Filter the figures', body: 'Pick a Location, Product, Employee or Season to see only their figures. Clear all filters puts everything back.' },
            { target: button('Refresh'), title: 'Refresh', body: 'Press Refresh to read the latest figures without leaving the page.' },
            { target: heading('Financial overview'), title: 'Financial overview', body: 'Revenue, cost of goods sold, expenses and profit for the period. Tick Compare with the period before to see how each moved.' },
            { target: '.dash-own', title: 'Figures for your industry', body: 'One card for each module your kind of business uses, for the dates you chose. Press a card to open its module. You see the cards you have permission for.' },
            { target: button('Cost of goods sold'), title: 'See what is behind a figure', body: 'Press a figure, such as Cost of goods sold or Total expenses, to list the records it is made of.' },
            { target: button('Excel'), title: 'Save the overview', body: 'Press Excel or PDF to save the overview for the dates you chose.' },
            { target: heading('Daily trend'), title: 'Daily trend', body: 'Takings and costs day by day. Press Table to read the same figures as numbers.' },
            { target: heading('Needs your attention'), title: 'Needs your attention', body: 'Approvals waiting for you and sessions left open. Press one to go straight to it.' },
            { target: heading('Activity'), title: 'Activity', body: 'How many records of each kind were made. Press Product sales, Purchases or another kind to open those records.' },
            { target: heading('Stock alerts'), title: 'Stock alerts', body: 'Products running low or out, per place.' },
            { target: button('Generate PO for inspection'), title: 'Order what is low', body: 'Press Generate PO for inspection to draft a purchase order from the alerts. Check and change it in Purchases before it is recorded.' },
            { target: heading('POS sessions'), title: 'Sessions', body: 'Point of sale and delivery sessions in the period, who ran them and what they took. Press one to open it.' },
            { target: heading('Monthly performance'), title: 'Monthly performance', body: 'Each month of the year side by side, so a slow month stands out.' },
            { target: heading('Revenue mix'), rev: 2, title: 'Revenue mix', body: 'How income splits between its kinds, such as product sales, accommodation, and invoices and accounts.' },
            { target: heading('Top selling products'), title: 'Top sellers', body: 'Your best products. Switch between Sales amount and Quantity with the tabs on the card.' },
            { target: heading('Top locations'), rev: 2, title: 'Top places and people', body: 'The locations and employees that sold the most. Where Top employees has tabs, use them to switch between sales and other services.' },
            { target: heading('Insights'), title: 'Insights', body: 'Short notes worked out from your figures, such as a product that stopped selling.' },
            { target: button('Payment receipts'), rev: 3, title: 'Find a receipt', body: 'Press Payment receipts, search for the payment, then print or send its receipt again. An order or session number opens it in View Reports. Press Back to Payment receipts, or the browser Back button, and the window opens again with the filters you had. When a session ended short, press the button in the Why column to read the reason in full.' },
            guideButton,
        ],
    },

    journals: {
        version: 2,
        steps: [
            { title: 'Journals and chart of accounts', body: 'The accounting ledger. Sales, purchases, payroll and the other modules post here through the account links, and you can post journal entries by hand.' },
            { target: button('Set up the default accounts'), data: true, title: 'Start with the default accounts', body: 'A new workspace has no accounts. Press Set up the default accounts to add a standard chart you can rename and extend.' },
            { target: button('New account'), title: 'Add an account', body: '1. Press New account.\n2. Pick the Section it belongs to, such as Current Assets.\n3. Type a G/L code and the account name.\n4. Press Save account.' },
            { target: button('Add missing default accounts'), title: 'Fill the gaps', body: 'Press Add missing default accounts to add any standard account your chart lacks. Your own accounts are not changed.' },
            { target: button('Account links'), title: 'Link the modules', body: 'Press Account links and pick a posting account for each line: revenue, receivables, stock, cost of sales, purchases, salaries, each sales point, room and payment method. Press Save links. A module will not post until its links are set.' },
            { target: button('Trial balance'), title: 'Trial balance', body: 'Press Trial balance to check debits against credits by account. Trial balance to Excel and Trial balance PDF save it.' },
            { target: heading('Month-end closing'), rev: 2, title: 'Month-end closing', body: 'Press Show the tools to open the closing tools. A month-end closing saves the balances at the end of a month, so opening balances load from it and its figures stay as reported.' },
            ...closingTools([
                { target: button('Open the last closing'), title: 'Open the last closing', body: 'Press Open the last closing to read the balances it saved.' },
                { target: button('Confirm closing'), title: 'Confirm closing', body: 'Press Confirm closing once you have checked the last closing. It can still be corrected until it is locked.' },
                { target: button('Lock closing'), title: 'Lock closing', body: 'Press Lock closing when the month is final. It is then left out of normal rebuilds, and only an admin can change it.' },
                { target: button('Rebuild closing'), title: 'Rebuild closing', body: 'Press Rebuild closing to work the last closing out again from the records as they are now, for example after a late correction.' },
                { target: button('Build monthly closings'), title: 'Build monthly closings', body: 'Press Build monthly closings to make every missing month-end closing, from your first posting up to the period you picked. Reports then load opening balances from them instead of adding up all history.' },
                { target: button('Build monthly closings with ledgers'), title: 'With ledgers', body: 'The same, and each closing also keeps the ledger lines behind its balances for an audit. It takes longer, so use it when you need that proof.' },
                { target: button('Open monthly closings'), title: 'Open monthly closings', body: 'Press Open monthly closings to list every saved closing with its summary, status and lock.' },
                { target: button('Find late changes'), title: 'Find late changes', body: 'Press Find late changes to find backdated or changed records that touch months already closed. Those months go into the recheck queue.' },
                { target: button('Open the recheck queue'), title: 'Open the recheck queue', body: 'Press Open the recheck queue to see the closing dates waiting to be worked out again.' },
                { target: button('Run the recheck queue'), title: 'Run the recheck queue', body: 'Press Run the recheck queue to rebuild the queued months that are not locked.' },
                { target: button('Run the queue, locked months too'), title: 'Locked months too', body: 'For admins. Rebuilds the queued months, locked ones included. Use it only when a locked month must take a correction.' },
                { target: button('Populate GL backlog'), title: 'Populate GL backlog', body: 'For admins. Posts ledger entries for older sales, purchases, stock, asset and business partner records that have none yet, locked months included. Records already posted are skipped, so it is safe to run again.' },
                { target: button('Migrate old desktop data'), title: 'Migrate old desktop data', body: 'Desktop app only, for the workspace super admin. Posts ledger entries for records this computer saved before the app had accounting, so totals such as Sales Amount include them. Safe to run again.' },
                { target: { text: 'What each tool does', within: '.mainview', kind: 'summary' }, title: 'What each tool does', body: 'Open What each tool does for a line on every tool you can use.' },
            ]),
            ...inTab('Chart of accounts', [
                { target: tab('Chart of accounts'), title: 'Chart of accounts', body: 'Every account with its opening balance, debits, credits and closing balance for the dates you pick.' },
                { target: field('Category'), title: 'Narrow the chart', body: 'Pick a Category or Statement to see part of the chart. Set From and To, or a Quick date, and press Show these dates.' },
                { target: button('Fold every section'), title: 'Fold sections', body: 'Press Fold every section to see section totals only. Press a section to open it again.' },
                { target: button('Edit'), data: true, title: 'Edit an account', body: 'Press Edit on an account to rename it or change its category. An account with postings cannot be deleted; stop using it instead.' },
            ]),
            ...inTab('General ledger and journals', [
                { target: tab('General ledger and journals'), title: 'General ledger', body: 'Every posting from every module, and the journal entries typed in here.' },
                { target: button('New journal entry'), title: 'Post a journal entry', body: '1. Press New journal entry.\n2. Set the Posting date, a Reference and a Description.\n3. Add a line per account with its Debit or Credit; Add a line for more.\n4. Press Post journal entry once debits equal credits. Close and keep what I typed saves your work for later.' },
                { target: button('Import journal entries'), title: 'Import entries', body: 'Press Download journal template, fill it in, then press Import journal entries. Problem rows are shown before anything posts.' },
                { target: button('Filters'), title: 'Find a posting', body: 'Press Filters to narrow by date, account, module or reference.' },
                { target: button('Ledger to Excel'), title: 'Save the ledger', body: 'Press Ledger to Excel or Ledger PDF to save the list as shown.' },
                { target: button('Open in'), data: true, title: 'Open the record', body: 'Press Open in beside a line, or in its details, to open the booking, sale, expense, invoice or stock line it came from, whatever dates that module is showing. If you do not have access to that module, or the line is older than today and you have no backlog access, a message says so instead.' },
            ]),
            ...inTab('VAT', [
                { target: tab('VAT'), title: 'The VAT return', body: 'VAT charged, claimed back and owed for a month, with every record behind it. Save it to Excel or PDF.' },
                { target: button('File this month'), data: true, title: 'File and pay', body: 'After the month ends, send the return on the tax office\'s portal, then press File this month. It is due by the 21st. Record the payment appears once it is filed. Needs the permission to file VAT returns.' },
            ]),
            ...inTab('Chart of accounts', [
                { target: { text: 'VAT', within: '.mainview', kind: 'th' }, data: true, title: 'VAT on expense accounts', body: 'Once VAT is on, each expense account shows the VAT its expenses and bill lines start with. An admin presses Edit on the account to change it. Settings, VAT shows the same choice and can set many at once.' },
            ]),
            ...inTab('Reports', [
                { target: tab('Reports'), title: 'Reports', body: 'The financial statements, worked out from the ledger for your dates.' },
                ...inTab('Profit and loss', [{ target: tab('Profit and loss'), title: 'Profit and loss', body: 'Revenue, cost of sales and expenses for the period, and the profit left.' }]),
                ...inTab('Trial balance', [{ target: tab('Trial balance'), title: 'Trial balance', body: 'Opening balance, debits, credits and closing balance by account.' }]),
                ...inTab('Balance sheet', [{ target: tab('Balance sheet'), title: 'Balance sheet', body: 'Assets, liabilities and equity at the end of the period.' }]),
                { target: button('Download Excel'), title: 'Download', body: 'Press Download Excel or Download PDF on any report.' },
            ]),
            { target: button('Load again'), section: 'General ledger and journals', title: 'Load again', body: 'Press Load again to read the ledger again with the filters you set.' },
            { target: button('Stop after this record', 'body'), section: 'Month-end closing', title: 'Stopping a backlog run', body: 'While Populate GL backlog runs, Stop after this record ends it once the record being posted is finished, never halfway. Force stop frees the controls at once; the record being posted still finishes safely.' },
            { target: button('Download a fresh template', 'body'), title: 'An import was refused', body: 'When a journal import has problems, nothing is posted and each problem is listed. Press Download a fresh template, fix the rows and import again.' },
            { target: { text: 'Cost lines', within: 'body', kind: 'th, label' }, section: 'General ledger and journals', title: 'Cost lines', body: 'Where the workspace has Cost lines, each journal line can carry a project, site or fund, and the ledger can be filtered by one.' },
            guideButton,
        ],
    },

    // Basic HR, for workspaces not moved to HRM.
    employees: {
        version: 2,
        steps: [
            { title: 'Employees', body: 'Everyone on your staff list, with department, position and contact details. Payroll and attendance read from this list.' },
            { target: button('Add Employee'), title: 'Add someone', body: '1. Set up departments and positions first.\n2. Press Add Employee.\n3. Fill in their details, department, position, hire date and pay.\n4. Save. Details missing flags anything payroll will need.' },
            { target: button('Import'), title: 'Add many at once', body: 'Press Import and choose an Excel file with one person per row; there is a template to fill in. Problem rows are shown before anything is saved.' },
            { target: field('Search by name'), title: 'Find someone', body: 'Search by name, ID, role or phone, and sort the list with the column headings.' },
            { target: tab('Current'), title: 'Current and dismissed', body: 'Open a person and press Enter a dismissal date when they leave. They move to Dismissed with the reason, and their history and pay slips stay on record.' },
            { target: button('More filters'), title: 'Narrow the list', body: 'Press More filters for department, position or hire date, then Apply filters.' },
            { title: 'Changing a record', body: 'Press a person, then Edit. The record is split into parts; change what you need and save, or Discard changes.' },
            guideButton,
        ],
    },

    departments: {
        version: 2,
        steps: [
            { title: 'Departments', body: 'Departments group your staff, for example Kitchen, Bar or Front desk. Payroll and reports can be split by department.' },
            { target: button('Add Department'), title: 'Add a department', body: 'Press Add Department, give it a name and a short description, and save.' },
            { target: tab('With people'), title: 'Who works where', body: 'With people lists departments with staff now; No one now shows the empty ones. Press a department to see its staff or rename it.' },
            { target: button('Import'), title: 'Import and export', body: 'Press Import to add many departments from Excel, or Export to save the list.' },
            guideButton,
        ],
    },

    positions: {
        version: 2,
        steps: [
            { title: 'Positions', body: 'Job titles such as Cook or Accountant. Each employee holds one.' },
            { target: button('Add Position'), title: 'Add a position', body: 'Press Add Position, name it and save. It can then be picked on an employee\u2019s form.' },
            { target: tab('With people'), title: 'Filled and empty', body: 'With people shows positions someone holds now; No one now shows the empty ones.' },
            { target: button('Import'), title: 'Import and export', body: 'Press Import to add many positions from Excel, or Export to save the list.' },
            guideButton,
        ],
    },

    attendance: {
        version: 2,
        steps: [
            { title: 'Attendance', body: 'The days each person worked in a month. Payroll uses these days to work out pay.' },
            { target: button('Post attendance'), title: 'Post a month', body: '1. Press Post attendance and pick the month and posting date.\n2. Choose the Excel or CSV file from your clock, or fill in the template.\n3. Check the people in the file: days worked against expected days, and anyone that needs a look.\n4. Post it. It may need approval before payroll can use it.' },
            { target: tab('Posted'), title: 'Posted and waiting', body: 'Posted months are ready for payroll. Waiting for approval, Approved and Rejected show postings still being checked. Approvers press Approve or reject.' },
            { title: 'Correcting a month', body: 'Open a month to see each person\u2019s days, hours and pay. Recount hours works them out again; Open in Payroll goes straight to paying it.' },
            { target: button('More filters'), title: 'Find a month', body: 'Press More filters for month, department or people with no pay. Clear the filters puts them back.' },
            { target: button('Export'), title: 'Export', body: 'Press Export to save the list. Inside a month, Export gives each person in it.' },
            guideButton,
        ],
    },

    payroll: {
        version: 2,
        steps: [
            { title: 'Payroll', body: 'Payroll turns posted attendance into pay slips for each month.' },
            { target: button('Open Attendance'), title: 'Attendance comes first', body: 'A month needs its attendance posted first. Press Open Attendance to post it.' },
            { title: 'Paying a month', body: '1. Pick the month and press Work out pay.\n2. Check each person: days worked, pay for days, additions, deductions and debt due.\n3. Change the days, add or take off an amount, or mark someone Not paid this month.\n4. Save. The pay slips are kept and posted to the accounts.' },
            { target: tab('Pay slips'), title: 'Pay slips', body: 'Every saved pay slip by person and month. Search by name, ID, position or bank; open one to print it or save it as a PDF.' },
            { target: tab('Months'), title: 'Months', body: 'Each paid month with its totals, to check against what was posted to the ledger.' },
            { target: button('Print or export'), title: 'Print or export', body: 'Press Print or export to save what is on screen.' },
            guideButton,
        ],
    },

    hrm: {
        version: 2,
        page: pageTitle('HR dashboard'),
        steps: [
            { title: 'HRM', body: 'HRM covers your staff from hiring to payroll. Each part has its own page in the side menu, each with its own tour, and you only see the pages your HR access allows.' },
            { common: true, target: 'nav.nav-list', title: 'The HRM pages', body: 'Press a page in the side menu to open it: My HR, Employees, HR lists, Attendance, Approvals, Leave, Payroll, Loans, Salary and tax and HR access, as your access allows.' },
            { target: button('Staff'), title: 'Quick links', body: 'Press a figure to jump to staff, attendance, leave, payroll or loans owed.' },
            { target: heading('Net pay by month'), title: 'Net pay by month', body: 'The total paid each month. Press Show as a table for the same figures as numbers.' },
            { target: heading('Away today'), title: 'Away today', body: 'People on leave or off today, so you can plan the day.' },
            { target: heading('Recent activity'), title: 'Recent activity', body: 'The latest HR changes. The Audit log lists every change with who made it.' },
            {
                onlyIf: { text: 'HR lists', within: 'nav.nav-list', kind: 'a, button' },
                title: 'Setting up HRM',
                body: '1. HR lists: departments, positions, work locations, levels, banks, document types, leave types and public holidays.\n2. Salary and tax: the salary split, pension and PAYE bands, and a structure per level.\n3. Employees: add your staff.\n4. Attendance settings, then import the clock file each month.\n5. Payroll: make a run.',
            },
            guideButton,
        ],
    },

    // One tour per HRM page. GuideContext picks 'hrm-<tab>' from ?tab=.
    'hrm-me': {
        version: 2,
        page: pageTitle('My HR'),
        steps: [
            { title: 'My HR', body: 'Your own HR record: details, payslips, attendance, leave, loans and pension. Only you see these here.' },
            ...inTab('My record', [{ target: tab('My record'), title: 'My record', body: 'Your details as HR holds them, your salary breakdown and the documents HR filed for you. Ask HR if anything is wrong.' }]),
            ...inTab('Payslips', [{ target: tab('Payslips'), title: 'Payslips', body: 'Every payslip paid to you. Open one to print it or save it as a PDF.' }]),
            ...inTab('Attendance', [{ target: tab('Attendance'), title: 'Attendance', body: 'Your days present, late and on leave each month, as payroll will use them.' }]),
            ...inTab('Leave', [{ target: tab('Leave'), title: 'Ask for leave', body: 'Press File leave, pick the leave type, first and last day and a reason, then Send the request. Follow it here until it is approved.' }]),
            ...inTab('Loans', [{ target: tab('Loans'), title: 'Ask for a loan', body: 'Press File a loan, pick loan or advance, the amount and how many months to repay, then Send for approval. See what is left to repay here.' }]),
            ...inTab('Pension', [{ target: tab('Pension'), title: 'Pension', body: 'What was taken for your pension each month, and what the company added.' }]),
            {
                target: { text: 'Your login is not linked', within: '.mainview', kind: '.ux-empty strong' },
                title: 'Not linked yet',
                body: 'Ask HR to put your staff number or email ID on your employee record. Your payslips and requests show here after that.',
            },
            {
                target: { text: 'My HR is for staff', within: '.mainview', kind: '.ux-empty strong' },
                title: 'Not linked yet',
                body: 'Ask HR to put your staff number or email ID on your employee record. Your payslips and requests show here after that.',
            },
            {
                target: { text: 'Your sign-in is not linked', within: '.mainview', kind: '.ux-empty strong' },
                title: 'Link your own record',
                body: '1. Open the Employees page.\n2. Open your own employee record, or add one if you have none.\n3. Put your sign-in ID in its Email ID and save.\nMy HR then shows your record, payslips, attendance, leave, loans and pension. Anyone who can edit employees can do this for you.',
            },
            guideButton,
        ],
    },

    'hrm-employees': {
        version: 2,
        page: pageTitle('Employees'),
        steps: [
            { title: 'Employees', body: 'Every employee file: personal details, job, pay, bank, documents and appraisals.' },
            { target: button('Add employee'), title: 'Add an employee', body: '1. Press Add employee.\n2. Identity: name, gender, date of birth, phone, emails and the Email ID they sign in with.\n3. Placement: department, position, level, housing cost level and work location, from HR lists.\n4. Employment: date joined, status and shift.\n5. Pay and bank: bank, account number and name, and when PAYE and pension start.\n6. Guarantor and first salary, then save.' },
            { target: button('Import'), title: 'Import employees', body: 'Press Import and choose a spreadsheet. Problem rows are shown before anything is saved.' },
            { target: button('Export'), title: 'Export', body: 'Press Export to save the list as shown.' },
            ...inTab('Working here', [{ target: tab('Working here'), title: 'Working here', body: 'Staff currently employed. Press a name to open their file and change it, add documents or record that they left.' }]),
            { target: tab('Details', '.hrm-panel'), section: 'Employee file', title: 'Details', body: 'Identity, placement, employment, bank and guarantor. Press Edit, change what you need and save.' },
            { target: tab('Salary', '.hrm-panel'), section: 'Employee file', title: 'Salary', body: 'What this person is paid: the structure from their level, any exception, and the breakdown payroll uses. Press Add a row for a new salary from a start date, or Correct on a row to fix it with a reason. Old rows stay, so pay history stays right.' },
            { target: tab('Pay history', '.hrm-panel'), section: 'Employee file', title: 'Pay history', body: 'Every payroll month they were on, newest first. Months not yet approved can still change. Export saves it.' },
            { target: tab('Documents', '.hrm-panel'), section: 'Employee file', title: 'Their documents', body: 'Contracts, IDs and other files for this person, with expiry dates. Add one or replace an old one here.' },
            { target: tab('Appraisals', '.hrm-panel'), section: 'Employee file', title: 'Their appraisals', body: 'Reviews for this person with ratings and the next appraisal date. Add a new one here.' },
            { target: tab('Sign-in', '.hrm-panel'), section: 'Employee file', title: 'Sign-in', body: 'The login linked to this file and what it can do in HRM. Send the setup link again if they never set their password.' },
            { target: button('Add a photo', '.hrm-panel'), section: 'Employee file', title: 'Photo', body: 'Press Add a photo to put their picture on the file.' },
            { target: button('Edit', '.hrm-panel'), section: 'Employee file', title: 'Edit the file', body: 'Press Edit, change any part of the file and save.' },
            { target: button('Export their records', '.hrm-panel'), section: 'Employee file', title: 'Export their records', body: 'Press Export their records to save everything held on this person in one file, removed documents included.' },
            { target: button('Record exit', '.hrm-panel'), section: 'Employee file', title: 'Record exit', body: 'When someone leaves, press Record exit, give the date and reason, and press Record the exit. From that date they cannot sign in, lose their permissions and drop out of payroll runs. End any open till session of theirs first.' },
            { target: button('Undo the exit', '.hrm-panel'), section: 'Employee file', title: 'Undo the exit', body: 'Press Undo the exit if an exit was recorded by mistake or they came back.' },
            { target: button('Delete', '.hrm-panel'), section: 'Employee file', title: 'Delete', body: 'For HR super admins. Only a file with nothing pointing at it, such as one added by mistake, can be deleted. Anyone with salary rows, documents, appraisals, a sign-in or other history is refused; record an exit for them instead.' },
            ...inTab('Left', [{ target: tab('Left'), title: 'Left', body: 'People who have left. Their records stay for payroll history and audits.' }]),
            ...inTab('Archived', [{ target: tab('Archived'), title: 'Archived', body: 'Files put away, such as ones made by mistake. Nothing is deleted.' }]),
            ...inTab('Documents', [{ target: tab('Documents'), title: 'Documents', body: 'Every document filed across your staff. Filter by Type or Expiry to find contracts or IDs running out.' }]),
            ...inTab('Appraisals', [{ target: tab('Appraisals'), title: 'Appraisals', body: 'Reviews by Rating and the Next appraisal date. Tick Show earlier appraisals too for the history.' }]),
            guideButton,
        ],
    },

    'hrm-lists': {
        version: 2,
        page: pageTitle('HR lists'),
        steps: [
            { title: 'HR lists', body: 'The lists the rest of HRM picks from. Fill these before adding employees.' },
            { target: button('Add'), title: 'Add to a list', body: '1. Open the list with its tab.\n2. Press Add.\n3. Fill in the name and the details that list asks for.\n4. Press Save.\nEntries in use are archived rather than deleted; tick Show archived to see them.' },
            ...inTab('Departments', [{ target: tab('Departments'), title: 'Departments', body: 'Departments, each with an optional parent department and location.' }]),
            ...inTab('Positions', [{ target: tab('Positions'), title: 'Positions', body: 'Job titles. Each employee holds one.' }]),
            ...inTab('Work locations', [{ target: tab('Work locations'), title: 'Work locations', body: 'Where staff work, with the city. Attendance rules and HR access can differ by location.' }]),
            ...inTab('Levels', [{ target: tab('Levels'), title: 'Levels', body: 'Grade levels. Salary structures in Salary and tax are set per level.' }]),
            ...inTab('Housing cost levels', [{ target: tab('Housing cost levels'), title: 'Housing cost levels', body: 'Used to work out rent relief for PAYE.' }]),
            ...inTab('Banks', [{ target: tab('Banks'), title: 'Banks', body: 'Banks salaries are paid into, with their CBN code.' }]),
            ...inTab('Document types', [{ target: tab('Document types'), title: 'Document types', body: 'Kinds of documents you file, such as an offer letter or ID.' }]),
            ...inTab('Leave types', [{ target: tab('Leave types'), title: 'Leave types', body: 'Annual, sick and other leave, with the most days a year, the months of service needed and how it counts.' }]),
            ...inTab('Public holidays', [{ target: tab('Public holidays'), title: 'Public holidays', body: 'Days nobody is expected at work, by Year. Attendance and leave skip them.' }]),
            guideButton,
        ],
    },

    'hrm-attendance': {
        version: 2,
        page: pageTitle('Attendance'),
        steps: [
            { title: 'Attendance', body: 'Clock-in records by month. Payroll uses the months for absences, lateness and penalties.' },
            ...inTab('Settings', [
                { target: tab('Settings'), title: 'Set the rules first', body: 'Pick the location under Settings for, or leave the default for every location.' },
                { target: heading('The month and the day'), title: 'The month and the day', body: 'The day a month starts, and the hours for a full, three-quarter and half day.' },
                { target: heading('Grace'), title: 'Grace', body: 'Minutes of grace and how many days a month each is allowed before a penalty.' },
                { target: heading('Off days and shifts'), title: 'Off days and shifts', body: 'Off days, the latest clock-in and earliest clock-out for each shift, and how many late or early days are allowed.' },
                { target: heading('Penalties'), title: 'Penalties', body: 'The amount taken when an allowance is used up. Penalty rules below adds your own.' },
                { target: heading("The clock's file"), title: 'Your clock file', body: 'Tell it which columns your clocking machine exports, then press Save the settings.' },
            ]),
            ...inTab('Uploads', [
                { target: tab('Uploads'), title: 'Uploads', body: 'Every clock file imported, by Month.' },
                { target: button('Import a clock file'), title: 'Import a clock file', body: '1. Press Import a clock file.\n2. Pick the Location and choose the file.\n3. Press Check the file; problems are shown before anything is saved.\n4. Save it. Punches are matched to staff by their biometric ID.' },
                { target: button('Import a summary'), title: 'Import a summary', body: 'Already have days worked per person? Press Import a summary and bring in the month\u2019s totals instead.' },
            ]),
            ...inTab('Months', [{ target: tab('Months'), title: 'Months', body: 'Each person\u2019s month: full, three-quarter and half days, single punches, late, early, leave and penalties. Press Days to see the day-by-day record. Export saves it.' }]),
            ...inTab('Offsite', [
                { target: tab('Offsite'), title: 'Offsite', body: 'Clock-outs made away from the office, such as site visits.' },
                { target: button('Record one'), title: 'Record an offsite clock-out', body: 'Press Record one, pick the employee, date, time they finished and where, add a note, then Save. It goes for approval.' },
            ]),
            guideButton,
        ],
    },

    'hrm-approvals': {
        version: 2,
        page: pageTitle('Approvals'),
        steps: [
            { title: 'Approvals', body: 'Everything waiting for your decision. You only see what your HR access lets you approve.' },
            ...inTab('Leave', [{ target: tab('Leave'), title: 'Leave', body: 'Leave requests waiting for you. Open one, check the dates and balance, then approve or decline it with a note.' }]),
            ...inTab('Loans', [{ target: tab('Loans'), title: 'Loans', body: 'Loan and advance requests. Open one to see the amount, monthly repayment and what is left, then decide.' }]),
            ...inTab('Offsite clock-outs', [{ target: tab('Offsite clock-outs'), title: 'Offsite clock-outs', body: 'Clock-outs made away from the office, by Month. Approve the ones you agree with.' }]),
            guideButton,
        ],
    },

    'hrm-leave': {
        version: 2,
        page: pageTitle('Leave'),
        steps: [
            { title: 'Leave', body: 'Leave requests from filing to approval. Leave types and their days come from HR lists.' },
            { title: 'Staff numbers open the person', body: 'On every HRM page, a name with a staff number, such as Ada Obi (102), opens that person\u2019s employee record when you can read employee records. Press Back to Leave, or the browser Back button, to return.' },
            { target: button('File leave'), title: 'File leave for someone', body: '1. Press File leave.\n2. Pick the employee and leave type.\n3. Set the first and last day and a reason.\n4. Press Send the request. It then goes through the approval steps.' },
            ...inTab('Waiting for me', [{ target: tab('Waiting for me'), title: 'Waiting for me', body: 'Requests that need your decision now. Open one to approve or decline it.' }]),
            ...inTab('All requests', [{ target: tab('All requests'), title: 'All requests', body: 'Every request with its status. Use Show to pick which.' }]),
            ...inTab('My leave', [{ target: tab('My leave'), title: 'My leave', body: 'Your own leave requests and where each one is: waiting, approved or turned down.' }]),
            { target: button('Ask for leave'), title: 'Ask for leave', body: '1. Press Ask for leave.\n2. Pick the leave type, the first and last day, and give a reason.\n3. Send the request. It shows under My leave until it is decided.' },
            { target: button('Export'), title: 'Export', body: 'Press Export to save the list as shown.' },
            guideButton,
        ],
    },

    'hrm-payroll': {
        version: 2,
        page: pageTitle('Payroll'),
        steps: [
            { title: 'Payroll', body: 'Monthly pay runs: work out pay, check it, approve it and post it to the ledger. Each stage needs its own HR access, so you may see only some of them.' },
            { target: button('New run'), title: 'Make a pay run', body: '1. Press New run.\n2. Pick the Month and Location.\n3. Press Make the run. Salaries, allowances, attendance, loans, pension and PAYE are worked out.\n4. Open the run, check each line, then send it for approval and post it.' },
            ...inTab('Runs', [{ target: tab('Runs'), title: 'Runs', body: 'Each run with its month, location, people, net pay and status. Open one to review and move it on.' }]),
            ...inTab('Payslips', [{ target: tab('Payslips'), title: 'Payslips', body: 'Pick From, To, Location or Department and press Show the payslips. Open PDF to print one; Export saves the list.' }]),
            ...inTab('Allowances', [
                { target: tab('Allowances'), title: 'Allowances', body: 'Extras and deductions on top of salary.' },
                { target: button('New allowance'), title: 'Add an allowance', body: 'Press New allowance. Name it, choose how it is worked out and the amount, when it is paid and who gets it, then Save the allowance.' },
                { target: heading('Paid once a year'), title: 'Paid once a year', body: 'Yearly allowances by Year. Record one paid outside payroll keeps the totals right.' },
            ]),
            ...inTab('Pension', [{ target: tab('Pension'), title: 'Pension', body: 'Pick the dates and filters and press Show the report for pension owed and remitted.' }]),
            ...inTab('Before HRM', [{ target: tab('Before HRM'), title: 'Before HRM', body: 'Pay from before you used HRM, so year-to-date PAYE comes out right.' }]),
            ...inTab('Settings', [{ target: tab('Settings'), title: 'Settings', body: 'How pay is worked out, the payslip note, whether PAYE and pension are taken, and emailing payslips after final approval. Save the settings.' }]),
            guideButton,
        ],
    },

    'hrm-loans': {
        version: 2,
        page: pageTitle('Loans'),
        steps: [
            { title: 'Loans and advances', body: 'Money lent to staff and how it is paid back. Repayments come off payroll each month.' },
            { target: button('File a loan'), title: 'File a loan or advance', body: '1. Press File a loan.\n2. Pick the employee and the Kind.\n3. Enter the amount, any interest, the months to repay and the first month taken from pay.\n4. Press Send for approval.' },
            ...inTab('Waiting for me', [{ target: tab('Waiting for me'), title: 'Waiting for me', body: 'Loan requests that need your decision.' }]),
            ...inTab('All loans', [{ target: tab('All loans'), title: 'All loans', body: 'Every loan with the amount, monthly repayment and what is left.' }]),
            ...inTab('My loans', [{ target: tab('My loans'), title: 'My loans', body: 'Your own loans and advances: what you asked for, what was approved and what is left to repay.' }]),
            { target: button('Ask for a loan'), title: 'Ask for a loan', body: '1. Press Ask for a loan.\n2. Pick loan or advance, the amount and how many months to repay.\n3. Send it for approval. It shows under My loans.' },
            { target: button('Export'), title: 'Export', body: 'Press Export to save the list as shown.' },
            guideButton,
        ],
    },

    'hrm-salary': {
        version: 2,
        page: pageTitle('Salary and tax'),
        steps: [
            { title: 'Salary and tax', body: 'How gross pay is split, the pension formulas, the PAYE bands and the salary for each level. You see the parts your HR access allows.' },
            ...inTab('Components, pension and bands', [
                { target: heading('How a gross is split'), title: 'How a gross is split', body: 'Set each part of a gross salary, such as basic, housing and transport, and how it is worked out. Press Save the components.' },
                { target: heading('Pension formulas'), title: 'Pension formulas', body: 'The employee and company pension each month. Press Save the formulas.' },
                { target: heading('PAYE bands'), title: 'PAYE bands', body: 'The tax bands and rates for a year. Add a band or Remove one, set the most rent relief, then Save the bands.' },
                { target: button('Recompute now'), title: 'Recompute saved salaries', body: 'After changing the rules, press Recompute now to apply them to saved salaries. Posted runs stay as they were.' },
            ]),
            ...inTab('Work out PAYE', [{ target: tab('Work out PAYE'), title: 'Try a salary', body: 'Type a monthly gross, pick a housing cost level and press Work it out to see the split, pension and tax before saving anything.' }]),
            ...inTab('Structures by level', [{ target: button('Add a structure'), title: 'Salary by level', body: 'Press Add a structure, pick the Level, the date it starts From and the monthly gross, then Save. New staff on that level start from it.' }]),
            ...inTab('Exceptions', [{ target: button('Add an exception'), title: 'Exceptions', body: 'Someone paid differently from their level? Press Add an exception, pick the employee, enter their monthly gross and a note, then Save.' }]),
            guideButton,
        ],
    },

    'hrm-access': {
        version: 2,
        page: pageTitle('HR access'),
        steps: [
            { title: 'HR access', body: 'Who can see and do what in HRM. Only people allowed to manage access can change it.' },
            ...inTab('Who holds what', [
                { target: tab('Who holds what'), title: 'Who holds what', body: 'Each person with their templates, extra permissions and locations.' },
                { target: button('Change'), data: true, title: 'Change someone\u2019s access', body: 'Press Change on a person, tick their templates and any extra permissions, pick the locations they cover, then save.' },
            ]),
            ...inTab('Templates', [
                { target: tab('Templates'), title: 'Templates', body: 'Ready-made sets of permissions, such as HR admin or department manager.' },
                { target: button('Add a template'), title: 'Add a template', body: 'Press Add a template, name it and tick its permissions. The Permission matrix shows every template side by side; Put default permissions back resets the built-in ones.' },
            ]),
            ...inTab('Networks', [{ target: tab('Networks'), title: 'Workplace networks', body: 'Turn on Only from these networks and list the office addresses, so HRM opens only from work. Press Save the list.' }]),
            ...inTab('Two-step sign-in', [{ target: tab('Two-step sign-in'), title: 'Two-step sign-in', body: 'Tick the roles that must use a code from an authenticator app, then Save. Who has it set up lists each person\u2019s device.' }]),
            ...inTab('Security', [{ target: tab('Security'), title: 'Security', body: 'Failed sign-ins with where they came from. Block an address to stop it, and see what else came from it.' }]),
            ...inTab('Audit log', [{ target: tab('Audit log'), title: 'Audit log', body: 'Every HR change. Filter by Who, Action and dates, then Apply filters.' }]),
            ...inTab('Security', [{ target: button('Block an address'), title: 'Block an address', body: 'Press Block an address, type the address and a reason, and press Block it. Sign-ins from it are refused. Press Unblock on a blocked address to let it in again.' }]),
            guideButton,
        ],
    },

    inventory: {
        version: 2,
        steps: [
            { title: 'Inventory', body: 'Inventory tracks every product in every place: what came in, what went out, and what is left.' },
            { target: field('From'), title: 'Dates and filters', body: 'Set From and To, and pick a Place, Type or Product. Press Apply filters; Reset clears them. Every tab follows these.' },
            ...inTab('Overview', [
                { target: tab('Overview'), title: 'Overview', body: 'Opening stock, purchases, sales, transfers, adjustments, production and closing stock for the period. Press a figure to list its records.' },
                { target: heading('Transactions'), title: 'Transactions', body: 'Every stock movement in the period. Press Download as PDF or Export to save it.' },
                { target: { text: 'Document no', within: '.mainview', kind: 'th' }, title: 'Open the document', body: 'Press a Document no or Reference to open what the line came from: the POS order, purchase, transfer, adjustment, count, production order, damage note or customer shipment. Press Back to Overview, or the browser Back button, to return to this list as it was. If you cannot open it, a message says why.' },
                { target: heading('Charts and insights'), title: 'Charts and insights', body: 'Pick 7, 30 or 90 days. See stock value by day, place and category, best sellers, items that did not sell, running low, expiring and below zero.' },
                { target: button('Count stock'), title: 'Count stock', body: 'Press Count stock to start a count. It opens Reconciliation.' },
            ]),
            ...inTab('Cost corrections', [
                { target: tab('Cost corrections'), title: 'Costs entered late', body: 'When a purchase, freight or a vendor invoice is entered late, the sales and production since then are corrected by themselves, each on its own day. Every correction is listed here with the records it covered. Nothing in a locked period changes.' },
                { target: heading('Purchases entered late before 31 December 2026'), title: 'Older records', body: 'Workspace admins only.\n1. Press Check older records. Checking posts nothing.\n2. Read what each late purchase would change. Any corrected before, by the system or by a journal, are left out by themselves.\n3. Press Post these corrections. Each sale and production gets its difference on its own day.\n4. Locked periods are left as they are.' },
            ]),
            ...inTab('Units and settings', [
                { target: tab('Units and settings'), title: 'Set this up first', body: 'Units and stock rules come before products.' },
                { target: heading('Units of measure'), title: 'Units of measure', body: '1. Press Add a unit.\n2. Give it a code and name, such as CRT, Crate.\n3. If it holds a number of another unit, pick that unit and how many.\n4. Press Save the units.' },
                { target: heading('Stock control'), title: 'Stock control', body: 'Tick Track expiry dates to be asked for them when receiving, Allow first expiring, first out, set the warning days and the daily stock alert email. Press Save the settings.' },
                { target: heading('Places and categories'), title: 'Places and categories', body: 'Which places sell and receive purchases, and which categories each holds. Press Open Settings to change them.' },
            ]),
            ...inTab('Products', [
                { target: tab('Products'), title: 'Products', body: 'Your product list with cost, price, units and restock level. Press a product to change it.' },
                { target: button('New product'), rev: 2, title: 'Add a product', body: '1. Press New product.\n2. What it is: name, kind, category, the units it is sold in and bought in, and a barcode if it has one.\n3. Prices: sales price, VIP and short rest prices if you use them, cost price. VAT when sold has to be chosen: in the price, added to it, zero rated or exempt.\n4. Stock: restock at, how many to order, where it is received and a preferred vendor.\n5. Production, if you make it, and a picture.\n6. Press Add the product.' },
                { target: button('Import'), title: 'Import products', body: 'Press Import and choose a spreadsheet. Problem rows are shown before anything is saved.' },
                { target: button('Print barcodes'), title: 'Barcodes, price list, menu', body: 'Press Print barcodes for labels, or Price list as PDF for a price list. Where you serve food, Menu QR codes opens the codes for a public menu people read on their phone.' },
                { target: heading('Batches on hand', 'body'), section: 'A product', title: 'Batches on hand', body: 'Open a product to see the batches still in each place, in the order its stock policy uses them up: first in first out, first expiring first out, or weighted average. Each batch shows when it came in, from where, how much is left, its cost, how old it is and when it expires. An expired batch is marked in red.' },
                { target: heading('Purchase receipts', 'body'), section: 'A product', title: 'Purchase receipts', body: 'Every purchase that brought it in, with how much has since been sold, moved or adjusted and what is left of it. Can it be reversed says whether the purchase can still be taken back. When it says No, press Why not to see the reason, such as stock from it already sold, and what would have to happen first.' },
            ]),
            ...inTab('Stock', [
                { target: tab('Stock'), title: 'Stock', body: 'What is in each place now, per product. Pick a Category to narrow it.' },
                { target: button('Choose the columns'), title: 'Columns and export', body: 'Press Choose the columns to pick the places and figures shown, then Export to Excel.' },
                { target: button('New transfer order'), title: 'Move stock between places', body: '1. Press New transfer order.\n2. Pick From, To and the Date.\n3. Add a line per product with how many move.\n4. Press Save as a draft, or Approve and post if you may approve it.' },
            ]),
            ...inTab('Movements', [
                { target: tab('Movements'), title: 'Movements', body: 'Every movement. Pick a Kind to trace how a quantity came about.' },
                { target: button('Look for duplicates'), title: 'Look for duplicates', body: 'Press Look for duplicates to list movements that look recorded twice, then check each one.' },
            ]),
            ...inTab('Adjustments', [
                { target: tab('Adjustments'), title: 'Adjustments', body: 'Corrections to stock. Past adjustments lists them, Requests holds those waiting for approval.' },
                { target: button('New adjustment'), title: 'Correct a quantity', body: '1. Press New adjustment.\n2. Choose what you are entering, the Date, a Reason and the Category.\n3. Type the products and quantities, add Notes.\n4. Save. It may need approval before stock changes.' },
            ]),
            ...inTab('Transfer orders', [
                { target: tab('Transfer orders'), title: 'Transfer orders', body: 'Stock on its way between places. Open one to approve it, post it or receive it at the other end. Earlier transfers holds the finished ones.' },
            ]),
            ...inTab('Production', [
                { target: tab('Production'), title: 'Production', body: 'Turn ingredients into products, and write off damaged or lost stock.' },
                { target: button('New production order'), title: 'Make something', body: '1. Press New production order.\n2. Pick what it Makes and How many.\n3. Choose where the components come from and where finished goods go.\n4. Check What it uses, then Save the draft. Post it when the batch is made.' },
                ...inTab('Damage and loss', [{ target: button('Write off stock'), title: 'Write off stock', body: 'Press Write off stock for broken, spoiled or missing items, with the quantity and a reason.' }]),
            ]),
            ...inTab('Reconciliation', [
                { target: tab('Reconciliation'), title: 'Reconciliation', body: 'Count what is on the shelf and compare it with what the system expects.' },
                { target: field('Date'), rev: 2, title: 'Count and save', body: '1. Pick the Date and Category.\n2. Type what you counted for each product.\n3. Add at least one photo or file of the count.\n4. Press Save the count. The server compares it with the records. Someone who only counts is not shown the records or the difference, and cannot export the count; people who see stock and admins can.' },
                { target: button('Reports'), title: 'Count reports', body: 'Press Reports to see past counts and the differences they found.' },
            ]),
            { target: button('Download the sheet'), section: 'Reconciliation', title: 'Count on paper', body: 'Press Download the sheet to print the products for this place, count them, then type the counts here.' },
            { target: button('Withdraw', 'body'), section: 'Transfer orders', title: 'Withdraw a transfer', body: 'While your transfer order is waiting, press Withdraw and give a note to take it back. Nothing moves.' },
            { target: button('See the stock lines', 'body'), section: 'Transfer orders', title: 'See the stock lines', body: 'On a posted transfer, press See the stock lines to list the stock that left one place and arrived at the other.' },
            { target: heading('Stock trail', 'body'), section: 'A stock record', title: 'Stock trail', body: 'Each transfer order, adjustment, production, assembly or disassembly order, damage note and count report has a Stock trail. It shows what each product held at each place when it was sent for approval (or when the count was saved), at each approval and when it posted, each with its date and time. Other entries in between adds up the sales, receipts and other movements that changed the figure. Press Show each entry to list them one by one, with the time, reference and who made each.' },
            { target: button('Turn it down', 'body'), section: 'Transfer orders', title: 'Turn down a transfer', body: 'An approver can turn a transfer down with a note saying why. The person who asked sees the note.' },
            guideButton,
        ],
    },

    assets: {
        version: 2,
        steps: [
            { title: 'Assets', body: 'The register of what your business owns, such as equipment and vehicles, with depreciation worked out each month.' },
            ...inTab('Groups', [
                { target: tab('Groups'), title: 'Start with groups', body: 'A group sets the depreciation method, useful life and accounts for every asset in it.' },
                { target: button('New group'), title: 'Add a group', body: '1. Press New group.\n2. Name it, pick the Method, useful life in months or a yearly rate, and the residual value.\n3. Pick the asset, depreciation, vendor, gain and loss accounts.\n4. Press Save group.' },
            ]),
            { target: button('New asset'), rev: 2, title: 'Add an asset', body: '1. Press New asset.\n2. The asset: name, group, serial number, where it is, who looks after it and the vendor.\n3. Cost and payment: date bought, cost, how much was paid and from which account. Where VAT is on, choose the VAT on the vendor\'s invoice; what you claim back stays out of the cost.\n4. Depreciation comes from the group; change it here if this asset differs.\n5. Press Save draft, then post it.' },
            { target: button('Ask for an asset'), title: 'Ask for an asset', body: 'Press Ask for an asset, say what it is needed for, how many and the price expected, then Send for approval. Shown once an admin turns on asset orders under Settings, Purchases.' },
            ...inTab('Orders', [{ target: tab('Orders'), title: 'Orders', body: 'Each asset being bought: waiting for approval, ordered, received in parts, invoiced, paid and put into use. Pick what to list under Show, and open an order for its next step.' }]),
            { target: button('Order it', 'body'), section: 'An asset order', title: 'Order it', body: 'Once a request is approved, press Order it, choose the vendor and the day it should arrive, then Mark as ordered.' },
            { target: button('Receive', 'body'), section: 'An asset order', title: 'Receive assets', body: 'Enter how many came in, with serial numbers. They go into the register at the cost expected. What did not come stays on the order.' },
            { target: button('Record the invoice', 'body'), section: 'An asset order', title: 'Record the invoice', body: 'Enter what the vendor charged. It shows the expected and actual cost, the VAT and what is owed before you post it. Delivery or installation can be added to the cost of the assets.' },
            { target: button('Put into use', 'body'), section: 'An asset order', title: 'Put into use', body: 'Set the day it is used from, the place, who looks after it and how it depreciates. Depreciation starts the month after.' },
            { target: button('Run depreciation'), title: 'Run depreciation', body: 'At month end press Run depreciation, pick the Up to date, check how many assets it covers, then press Approve and post.' },
            { target: button('Export'), title: 'Export and register', body: 'Press Export for a spreadsheet, or Register as PDF for the full register.' },
            ...inTab('Assets', [{ target: tab('Assets'), title: 'Assets', body: 'Each asset with its cost, depreciation so far and value now. Open one to post, move or dispose of it.' }]),
            ...inTab('Depreciation', [{ target: tab('Depreciation'), title: 'Depreciation', body: 'Each depreciation run and what it posted.' }]),
            ...inTab('Disposals', [{ target: tab('Disposals'), title: 'Disposals', body: 'Assets sold or written off, with the gain or loss posted.' }]),
            ...inTab('Requests', [{ target: tab('Requests'), title: 'Requests', body: 'Asset postings waiting for approval. Open one to approve or decline it.' }]),
            { target: button('Post depreciation', 'body'), section: 'An asset', title: 'Post depreciation', body: 'Open an asset in use and press Post depreciation to post its depreciation for the period. The book value drops by that amount.' },
            { target: button('Pay the vendor', 'body'), section: 'An asset', title: 'Pay the vendor', body: 'When an asset was bought on credit, press Pay the vendor, pick the payment method and amount, and post it. What is still owed shows on the asset.' },
            { target: { text: 'Cost lines', within: 'body', kind: 'legend' }, section: 'A new asset', title: 'Cost lines', body: 'Say which project, site or fund this belongs to. Only shown where Cost lines is part of the workspace.' },
            guideButton,
        ],
    },

    sales: {
        version: 2,
        steps: [
            { title: 'Sales', body: 'Sales holds each day\u2019s takings, rentals and invoices, and posts them to the ledger.' },
            { target: button('Post a sales day'), title: 'Post a sales day', body: '1. Press Post a sales day and set the Posting date.\n2. For each person who sold: pick them, enter their total sales and any amount not paid, then Add employee sales.\n3. Press Approve request, or send it for approval.' },
            { target: button('Debts still owed'), title: 'Debts still owed', body: 'Press Debts still owed to see sales not yet paid in full, by person.' },
            { target: button('Send offline sales'), title: 'Offline sales', body: 'Press Send offline sales to send what was recorded while the connection was down.' },
            { target: field('From'), title: 'Dates and filters', body: 'Set From and To and the Sales person, then press Apply filters.' },
            { target: button('Print sales report'), title: 'Print and export', body: 'Press Print sales report, or Export for a spreadsheet.' },
            ...inTab('Sales days', [{ target: tab('Sales days'), title: 'Sales days', body: 'Each posted day. Open one to see its lines, payments and approval.' }]),
            ...inTab('Rentals', [
                { target: tab('Rentals'), title: 'Rentals', body: 'Rent from your rental spaces and what each renter owes.' },
                { target: button('Record a rental payment'), title: 'Record rent', body: '1. Press Record a rental payment.\n2. Pick the payment date, rental space and month.\n3. Check the rent, previous debt and expected payment, then enter what was paid; the balance works itself out.\n4. Add the payment point, receipt number, who paid and a photo of the receipt.\n5. Press Post rental.' },
            ]),
            ...inTab('Debt recovery', [
                { target: tab('Debt recovery'), title: 'Debt recovery', body: 'Money collected against earlier unpaid sales.' },
                { target: button('Recover a debt'), title: 'Recover a debt', body: '1. Press Recover a debt.\n2. Pick the employee, month and year to see their debts.\n3. Add a debt recovery for what was paid.\n4. Press Post recovery.' },
            ]),
            ...inTab('Quotes, orders and invoices', [
                { target: tab('Quotes, orders and invoices'), title: 'Quotes, orders and invoices', body: 'Documents for business customers. A quote becomes an order, then an invoice.' },
                { target: button('New quote, order or invoice'), title: 'Make a document', body: '1. Press New quote, order or invoice and pick the Document type.\n2. Pick the Customer (or New customer), the date and due date.\n3. Add a line per product: where it is sold from, quantity, unit price, discount, tax and income account.\n4. Press Save. Open it later to turn it into the next stage.' },
                { target: button('Payment from a customer'), title: 'Take a customer payment', body: '1. Press Payment from a customer.\n2. Pick the customer and the invoices it is Against.\n3. Enter the amount, where it was paid into, the date and reference.\n4. Add proof of payment and press Record.' },
            ]),
            ...inTab('Reports', [
                { target: tab('Reports'), title: 'Reports', body: 'Sales and customer reports.' },
                { target: heading('Debt report'), title: 'Debt report', body: 'Pick the Employee, Month and Year, then press Print debt report.' },
                { target: heading('Customer reports'), title: 'Customer reports', body: 'Pick the Report, the Customer and the As at date, then press Show report.' },
            ]),
            { target: button('Reverse sales day', 'body'), section: 'A sales day', title: 'Reverse a sales day', body: 'Open a posted sales day and press Reverse sales day with a reason. Reversing entries are posted for everything the day posted, and the day can then be posted again. The record stays, marked reversed. A day with money already paid back cannot be reversed; correct the session instead.' },
            { target: button('Reverse rental payment', 'body'), section: 'A rental payment', title: 'Reverse a rental payment', body: 'For admins. Open a rental payment and press Reverse rental payment with a reason. Reversing entries are posted and the record stays, marked Reversed. Record the payment again if it was entered wrongly.' },
            guideButton,
        ],
    },

    'business-partners': {
        version: 2,
        steps: [
            { title: 'Customers and vendors', body: 'The people and businesses you sell to and buy from, with what each owes or is owed.' },
            { target: button('New customer'), rev: 2, title: 'Add a customer', body: '1. Press New customer.\n2. Fill in the name, type, contact person, phone, email and tax ID.\n3. Set payment terms in days and the address.\n4. Choose their VAT. As each product is set suits most customers.\n5. Press Save customer.' },
            { target: button('Export'), title: 'Export and filters', body: 'Press Export for a spreadsheet, or Filters then Apply filters to narrow the list.' },
            ...inTab('Customers', [
                { target: tab('Customers'), title: 'Customers', body: 'Each customer with their balance. Open one for their documents and payments.' },
                { target: { text: 'Credit limit', within: '.mainview', kind: 'th', whole: true }, title: 'Credit limit column', body: 'Shown while the customer funds check is on: each customer\'s approved credit limit, None, or the request still waiting for approval.' },
            ]),
            ...inTab('Vendors', [
                { target: tab('Vendors'), title: 'Vendors', body: 'Suppliers with what you owe each one.' },
                { target: button('New vendor'), rev: 2, title: 'Add a vendor', body: 'Press New vendor, fill in the same details as a customer, with their VAT and tax ID, and press Save vendor.' },
                { target: button('Link old purchases to vendors'), title: 'Link old purchases', body: 'Press Link old purchases to vendors to match purchases recorded before vendors existed to the right vendor.' },
            ]),
            ...inTab('Sales documents', [{ target: tab('Sales documents'), title: 'Sales documents', body: 'Quotes, orders and invoices sent to customers. New quote, order or invoice starts one.' }]),
            ...inTab('Bills', [
                { target: tab('Bills'), title: 'Bills', body: 'Bills from vendors, unpaid and paid.' },
                { target: button('New bill'), rev: 2, title: 'Record a bill', body: '1. Press New bill.\n2. Pick the Vendor, type their invoice number, bill date and due date.\n3. Add a line per item: what it is for, quantity, unit price, tax and expense account. Where VAT is on, each line starts with its account\'s VAT. Choose what the vendor\'s invoice shows.\n4. Press Post bill.' },
            ]),
            ...inTab('Payments', [
                { target: tab('Payments'), title: 'Payments', body: 'Money paid to vendors and received from customers.' },
                { target: button('Pay a vendor'), title: 'Pay a vendor', body: '1. Press Pay a vendor.\n2. Pick the vendor and the bills it is Against.\n3. Enter the amount, the account it is Paid from, the date and reference.\n4. Add proof of payment and press Record.' },
            ]),
            ...inTab('Credit limits', [
                { target: tab('Credit limits'), title: 'Credit limits', body: 'Whether customers may buy more than they have paid in, and by how much. Each customer shows what they have paid less what was invoiced, what is promised to their open orders, what is left, and their credit limit.' },
                { target: heading('Customer funds check'), rev: 2, title: 'The funds check', body: 'Shows whether the check is on. While it is on, a sales order, a shipment or an invoice is refused when the customer has not paid in enough to cover it, unless the shortfall fits within their credit limit. The message says how much is missing. A workspace admin turns it on or off in Settings, Customer credit.' },
                { target: '.mainview .bpx-credit-set', rev: 2, title: 'Set or ask for a limit', body: 'If you approve credit limits at the final rank, the button says Set credit limits and what you save applies at once; the note is optional. Everyone else sees Ask for credit limits, and the request waits for the approvers.\n1. Press the button, or Set a limit or Ask for a limit beside one customer.\n2. Pick the customer, then Give a limit with the amount, or Turn credit off.\n3. Press Add another customer for several at once.\n4. Press Save limits, or say why it is needed and press Send for approval.' },
                { target: heading('Requests'), title: 'Approving requests', body: 'Requests go up the ranks set on Settings, Approval Rules, Customers & Vendors. Press Approve or Turn down on one waiting for you. Limits change only at the final approval. The person who asked can withdraw it while it waits.' },
            ]),
            ...inTab('Reports', [{ target: tab('Reports'), title: 'Reports', body: 'Pick the Report, the customer or vendor and the dates, then press Show report for a statement or aged balances.' }]),
            { target: '.bpx-panel .bpx-credit-ask', section: 'A partner', title: 'Credit limit', body: 'While the funds check is on, a customer shows their credit limit here. If you approve at the final rank, press Set a credit limit or Change the credit limit and it applies at once. Otherwise press Ask for a credit limit, say why, and it goes to the approvers. While a request waits, the button is hidden and the request number shows instead.' },
            { target: button('Change details', 'body'), section: 'A partner', title: 'Change a partner', body: 'Open a customer or vendor and press Change details to update their name, contacts, terms or account.' },
            { target: button('Download statement', 'body'), section: 'A partner', title: 'Statement', body: 'Press Download statement for every document and payment with this partner and the running balance.' },
            { target: button('Use again', 'body'), section: 'A partner', title: 'Use again', body: 'A partner no longer in use is not offered on new documents, but what is owed can still be settled. Press Use again to offer them again.' },
            { target: button('Ship the goods', 'body'), section: 'A document', title: 'Ship the goods', body: 'On a sales order, press Ship the goods and pick the date shipped. The products leave stock at the places on each line and their cost is posted. This cannot be undone from here.' },
            { target: button('Credit note', 'body'), section: 'A document', title: 'Credit note', body: 'On an invoice, press Credit note to take back all or part of it: the quantity or amount of each line, what goes back into stock, and why. Its VAT comes back too. Needs the permission to post credit notes.' },
            { target: '.vat-figures', section: 'A document', data: true, title: 'VAT on a document', body: 'Once VAT is on, each line shows its VAT and the document adds up the amount before VAT, the VAT and the total. It follows the product and the customer or vendor, so nobody types it.' },
            { target: '.bpx-list-price', section: 'A document', data: true, rev: 2, title: 'List prices', body: 'Where your workspace has Price lists, the customer\'s list price shows under the unit price. A promotion that runs on Sales documents fills the line discount and shows its number. A lower price needs Override prices and a reason. Below the floor a quote or order waits for pricing approval and cannot be shipped or invoiced until it is approved.' },
            { target: button('Link old purchases to vendors'), section: 'Vendors', title: 'Link old purchases', body: 'For admins. Purchases recorded before vendors were kept here carry only the name as typed. Press Link old purchases to vendors to link each one to the vendor with the same or a close name; a vendor is added where none is close. Amounts, stock and the accounts do not change. Check the vendor list afterwards for any that should be one.' },
            { target: { text: 'Cost lines', within: 'body', kind: 'legend' }, section: 'A new bill or sales document', title: 'Cost lines', body: 'Say which project, site or fund this belongs to. Only shown where Cost lines is part of the workspace.' },
            guideButton,
        ],
    },

    pos: {
        version: 2,
        steps: [
            { title: 'Point of Sale', body: 'Take orders at the counter, collect payment and close each session at the end of a shift.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'Pick your place', body: 'Each place has its own tills. Press the place you are selling at.' },
            { target: heading('Tills'), title: 'Tills', body: 'Each till shows if it is free, waiting for payment, waiting to deliver or in use. Press a till to open its order screen.' },
            { target: field('Show'), title: 'Show', body: 'Show only free tills, those waiting for payment or those waiting to deliver.' },
            { title: 'Taking an order', body: '1. Press products by category, or search, to add them.\n2. Change quantities on the order.\n3. Press pay, pick one or more payment methods and the amounts.\n4. The receipt prints; it can be printed again later from Payment receipts.' },
            { title: 'Your session', body: 'Your first sale opens a session on your till. At the end of your shift, end the session and enter the cash you counted. A shortage is recorded against the session, and a supervisor may need to approve it.' },
            { target: button('All sessions'), title: 'All sessions', body: 'Press All sessions to see open and closed sessions, what each took and any shortage.' },
            { target: button('Sync now'), title: 'Sync now', body: 'Press Sync now to send sales taken offline and read the latest prices and stock.' },
            { target: button('New sale'), title: 'New sale', body: 'In a shop, press New sale to start an order at the counter.' },
            { target: heading('Open sales'), title: 'Open sales', body: 'Sales placed and not paid yet, oldest first. Open one to take payment or change it.' },
            { target: button('Add a table'), title: 'Add a table', body: 'In a restaurant, press Add a table, name it and press Add the table. Each table keeps its own orders.' },
            { target: '[title^="Search by name, ID or barcode"], input[aria-label="Search by name, ID or barcode"]', section: 'Order screen', title: 'Find a product', body: 'Press Search or scan and type a name, ID or barcode, or press a category and then the product. A barcode scanner works without opening the search.' },
            { target: '.till-order-card', section: 'Order screen', title: 'The order', body: 'What you add lands here. Press a line to change its quantity with the number pad or take it off. The total updates as you go.' },
            { target: button('New order'), section: 'Order screen', title: 'Another order', body: 'Press New order to start a second order at the same till or table, for example for a guest paying alone.' },
            { target: button('All orders'), section: 'Order screen', title: 'All orders', body: 'Press All orders to list the orders here. Search by number, amount or who placed it, use the chips to show one kind, and sort newest, oldest, highest or lowest.' },
            { target: button('Mark items delivered'), section: 'Order screen', title: 'Mark items delivered', body: 'Press Mark items delivered when the order has gone out. Delivery and stock see it at once.' },
            { target: '.till-prints', section: 'Order screen', title: 'Print slips', body: 'Press Kitchen, Bar or Customer to print that slip. Which ones show is set in Settings, Receipts.' },
            { target: button('Take payment'), section: 'Order screen', title: 'Take payment', body: 'Press Take payment when the customer is ready to pay.' },
            { target: '[aria-label="Payment method"]', section: 'Payment', title: 'Paid by', body: 'Press each payment method the customer used and type its amount. One bill can be split across several methods.' },
            { target: button('Charge to folio'), section: 'Payment', rev: 2, title: 'Charge to folio', body: 'Where your workspace has Folios and you may charge them, press Charge to folio, find the guest, patient or tab by folio number, name or room, and pick it. Part or all of the bill goes on the folio and the rest can be paid any other way. A folio at its limit cannot be picked, and the server checks the folio again when you record the payment. Offline, it searches the folios this till last loaded, and the server checks the charge when the payment reaches it.' },
            { title: 'Fleet accounts', body: 'Where your workspace has Forecourt, a folio with vehicles asks which vehicle is filling up, and which of its drivers. You can type the plate number in Find the folio. The server refuses a vehicle over its limit for the month and keeps the payment for review.' },
            { title: 'Controlled products', body: 'Where your workspace has Controlled products, adding a controlled product asks for the prescription number and prescriber, once per line, and both go on the controlled register. Without Sell controlled products the till refuses it, and the server refuses the order too.' },
            { title: 'Dishes made from a recipe', body: 'Where your workspace has Kitchen display and recipes, a dish with a recipe is not refused for having none of the dish in stock and shows no stock count. When the sale reaches the server, its ingredients are taken out instead.' },
            { target: button('Pay with a voucher'), section: 'Payment', title: 'Pay with a voucher', body: 'Where your workspace has Returns, loyalty and vouchers, press Pay with a voucher, type the code from the slip and press Check the voucher. What is left on it shows, and you can lower the amount it pays. The server takes it off the voucher when the payment is recorded.' },
            { target: button('Sell a voucher'), section: 'Order screen', title: 'Sell a voucher', body: 'With Sell gift vouchers, press Sell a voucher, type its value and how it was paid, and save. The money goes into your own open session, so it is expected when you count. Give the customer the code that shows.' },
            { target: button('Loyalty customer'), section: 'Payment', title: 'Loyalty points', body: 'Press Loyalty customer and type the customer\'s phone number. A new customer joins with their name. The sale earns points, and you can type points they have to pay part of the bill.' },
            { target: button('Return items', 'body'), section: 'Order screen', data: true, title: 'Return items', body: 'In All orders, a paid order shows Return items for people who make returns. It opens Returns with the order filled in.' },
            { target: { text: 'Change price', within: 'body', kind: 'button', whole: true }, section: 'Order screen', data: true, title: 'Change price', body: 'With Override prices, press Change price under an order line and type the new price for one unit. It cannot go below the floor on the price list, and a changed line gets no promotion. Lines priced from a price list or promotion say so under their name.' },
            { target: '[aria-label="Cash handed over"]', section: 'Payment', title: 'Cash handed over', body: 'For cash, type what the customer handed over and the change to give back is shown.' },
            { target: button('Record payment', 'body'), section: 'Payment', title: 'Record the payment', body: 'Check the amounts, then press Record payment. Back to the amounts lets you fix them first; Cancel payment leaves the order unpaid.' },
            { target: heading('People'), section: 'Sessions', title: 'People', body: 'Everyone who sells at a sales point. Search by name, ID or sales point, and use the chips to show Everyone, Open, Ended, No session yet or Cannot start.' },
            { target: button('Start session'), section: 'Sessions', title: 'Start a session', body: 'Press Start session next to a person before they sell, and type the cash in the drawer. It is added to the cash expected at the end.' },
            { target: button('End session'), section: 'Sessions', title: 'End a session', body: '1. Press End session.\n2. Check what the session holds.\n3. Type the cash counted at each pay point.\n4. Confirm. What is short is recorded as the session\u2019s debt. Where staff are not charged for shortages, pick the account it goes to if you may.\n5. If it is short, write why you are ending it anyway. The note is required and shows in the reports and the ledger. Anyone but an admin gets two checks of their counts.', rev: 3 },
            { target: button('Correct ended sessions'), section: 'Sessions', title: 'Correct an ended session', body: 'Press Correct ended sessions, pick the days and press Show sessions, then press Correct and end again on the one to count again. Press Current sessions when done.' },
            { target: button('Start the Session Manager'), id: 'pos|session-manager', section: 'Sessions', title: 'Session Manager', body: 'Where your workspace uses it, the Session Manager opens and closes the business day. Start it before the first session and stop it after the last one ends.' },
            { target: heading('Shortages and the accounts they go to'), section: 'Sessions', title: 'Shortages to put to an account', body: 'Where staff are not charged, each session that closed short is listed with its account. Press Choose account or Change account to set it. One left alone goes to the default account.' },
            { target: button('Stop the Session Manager'), id: 'pos|session-manager', section: 'Sessions', title: 'Session Manager', body: 'The Session Manager is running for today. Stop it after the last session ends to close the business day.' },
            { target: button('Run account clearing'), section: 'Sessions', title: 'Account clearing', body: 'Press Run account clearing to move what each auto-clear payment method took to its receiving account. It shows the postings first. A button to clear what is left from earlier days shows when there is any.' },
            { target: button('View reports'), section: 'Sessions', title: 'Session reports', body: 'Press View reports, pick the days and read or print what each session took.' },
            ...offlineSync,
            guideButton,
        ],
    },

    delivery: {
        version: 2,
        steps: [
            { title: 'Order delivery', body: 'Serve orders to tables or counters, and see what is still waiting.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'Pick your place', body: 'Press the place you are serving.' },
            { target: heading('Tables'), title: 'Tables', body: 'Each table shows whether it has anything to deliver. Press one to see its orders.' },
            { target: heading('Tills'), title: 'Tills', body: 'Each till shows whether it has anything to deliver. Press one to see its orders.' },
            { target: field('Show'), title: 'Show', body: 'Show every table, only those with orders to deliver, or those with nothing waiting.' },
            { title: 'Delivering an order', body: 'Open a table and mark each item delivered as it goes out. The till sees it at once.' },
            { target: heading('Orders at this table'), section: 'At a table', title: 'Orders at this table', body: 'Press an order to deliver what is left on it. Search by order number or who placed it.' },
            { target: '[aria-label="Show orders"]', section: 'At a table', title: 'Show orders', body: 'Pick All, To deliver, Delivered or Cancelled. The number on each says how many orders it holds.' },
            { target: button('Deliver every order here'), section: 'At a table', title: 'Deliver every order here', body: 'Press Deliver every order here to deliver what is left on every order at this table in one go.' },
            { target: heading('Orders at this till'), section: 'At a till', title: 'Orders at this till', body: 'Press an order to deliver what is left on it. Search by order number or who placed it.' },
            { target: button('Back to tills'), section: 'At a till', title: 'Back to tills', body: 'Press Back to tills, or the arrows to go to the previous or next till.' },
            { target: button('Back to tables'), section: 'At a table', title: 'Back to tables', body: 'Press Back to tables, or the arrows to go to the previous or next table.' },
            { target: button('All sessions'), title: 'All sessions', body: 'Press All sessions to see delivery sessions and what each delivered.' },
            { target: button('Sync now'), title: 'Sync now', body: 'Press Sync now to send what was done offline and read the latest orders.' },
            ...offlineSync,
            guideButton,
        ],
    },

    accommodations: {
        version: 2,
        steps: [
            { title: 'Accommodation', body: 'Bookings, rooms and guests in one place, with what each guest has paid and still owes.' },
            { target: button('Book a room'), title: 'Book a room', body: '1. Press Book a room.\n2. Pick the Guest, or Add a new guest.\n3. Pick the Room, the day it is posted on, arrival and departure dates and times.\n4. Add a note if needed and press Book the room. The price comes from the room.' },
            { target: button('Rooms in use today'), title: 'Rooms in use today', body: 'Press Rooms in use today to see who is in which room and who leaves today.' },
            { target: field('From'), title: 'Dates and filters', body: 'Set From and To, use Filters for room, guest or status, then press Apply filters.' },
            { target: button('Print report'), title: 'Print and export', body: 'Press Print report, or Export for a spreadsheet.' },
            ...inTab('Bookings', [{ target: tab('Bookings'), title: 'Bookings', body: 'Each booking with its dates, room, amount and balance. Open one to take a payment, extend the stay or check the guest out.' }]),
            ...inTab('Rooms', [
                { target: tab('Rooms'), title: 'Rooms', body: 'Every room on the chosen day: free, booked or in use.' },
                { target: field('Day'), title: 'Look ahead', body: 'Pick a Day, such as next weekend, to see what is free before booking.' },
            ]),
            ...inTab('Guests', [
                { target: tab('Guests'), title: 'Guests', body: 'Your guest list with contact details and past stays.' },
                { target: button('Add a guest'), title: 'Add a guest', body: 'Press Add a guest, fill in the full name and phone number (the rest is optional, such as ID document and number), and press Add guest.' },
                { target: button('Import from Excel'), title: 'Import guests', body: 'Press Import from Excel to add many guests from a spreadsheet.' },
            ]),
            { target: button('Registration form', 'body'), section: 'A booking', title: 'Registration form', body: 'Open a booking and press Registration form to print the form for the guest to sign.' },
            { target: button('Reverse booking', 'body'), section: 'A booking', title: 'Reverse a booking', body: 'Press Reverse booking and give the reason. Reversing entries are posted and the booking stays on record, marked reversed.' },
            { target: button('Change details', 'body'), section: 'A guest', title: 'Change a guest', body: 'Open a guest and press Change details to correct their name, contacts or ID.' },
            { target: button('See the receipts report', 'body'), section: 'A payment', title: 'A receipt number used before', body: 'If the receipt number was used before, press See the receipts report to find where, then use the right number.' },
            guideButton,
        ],
    },

    folios: {
        version: 1,
        steps: [
            { title: 'Folios', body: 'Open accounts for guests, patients, students, table tabs and companies. Charges collect on a folio until it is settled. Nothing on a folio is ever deleted.' },
            { target: button('Open a folio'), title: 'Open a folio', body: '1. Press Open a folio.\n2. Choose who it is for and type the name, plus the room, patient or table number the till searches by.\n3. Set a credit limit if it needs one, and tick the tills that may charge it (none ticked means any till).\n4. Press Open the folio.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'Open, closed and corrections', body: 'Show open or closed folios, or the corrections waiting for approval and decided before.' },
            { target: '.mainview .ux-toolbar input', title: 'Find a folio', body: 'Search by folio number, name, room or phone, then press a folio to open it.' },
            { target: { text: 'Charge', within: 'body', kind: 'button', whole: true }, section: 'A folio', title: 'Charge it', body: 'Press Charge, type the amount, what it is for and the date, then press Charge it. Charges from the till land here too, with the order number that opens the order.' },
            { target: button('Take payment', 'body'), section: 'A folio', title: 'Take payment', body: 'Press Take payment, pick the payment method and amount, and type the receipt or reference for anything but cash. Split across another method adds a second payment.' },
            { target: button('Move balance', 'body'), section: 'A folio', title: 'Move the balance', body: 'Press Move balance to send what is owed to another folio, or to a company customer as a posted invoice.' },
            { target: button('Statement PDF', 'body'), section: 'A folio', title: 'Statement', body: 'Press Statement PDF to download every line with the running balance.' },
            { target: button('Ask to correct', 'body'), section: 'A folio', data: true, rev: 2, title: 'Correct a line', body: 'A wrong charge or payment is reversed by a correction, never deleted. Press Ask to correct, say why and send it. You see the button on charges if you may charge folios, and on payments if you may take payments. It waits for the approvers in Settings, Approval Rules, Folios.' },
            { target: button('Close folio', 'body'), section: 'A folio', title: 'Close it', body: 'Once nothing is owed and no correction waits, press Close folio. Open again reopens it.' },
            guideButton,
        ],
    },

    'price-lists': {
        version: 1,
        steps: [
            { title: 'Price lists', body: 'Prices for chosen customers, customer groups or sales points, and promotions at the till. The till and Sales documents use them, and the server checks them again. Nothing is deleted.' },
            { target: button('New price list'), title: 'Make a price list', body: '1. Press New price list and name it.\n2. Choose who it is for and where it is used: the till, Sales documents or both.\n3. Add a line per product with its price, the quantity it starts from and a floor if it needs one.\n4. Press Save the price list.' },
            { target: button('New promotion'), rev: 2, title: 'Run a promotion', body: 'Press New promotion and pick buy and get, a percentage off a category, or a timed price. Set the dates, days, times and sales points it runs at, tick Till, Sales documents or both under Runs on, then save it.' },
            { target: button('New customer group'), title: 'Customer groups', body: 'Put company customers in a group so one price list covers them all.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'Lists, promotions, groups and approvals', body: 'Pricing approvals lists the Sales quotes and orders priced below the floor that wait for a decision.' },
            { target: button('Change the list', 'body'), section: 'A price list', title: 'Change a list', body: 'Open a list and press Change the list to change its prices. A line taken off is kept on record.' },
            { target: button('Price list PDF', 'body'), section: 'A price list', title: 'Price list PDF', body: 'Press Price list PDF to download the prices.' },
            { target: button('Approve', 'body'), section: 'Pricing approvals', data: true, title: 'Decide a price', body: 'Press Approve or Turn down. The document number opens the quote or order. Nobody approves their own request.' },
            guideButton,
        ],
    },

    returns: {
        version: 1,
        steps: [
            { title: 'Returns', body: 'Goods brought back against a till receipt, refunds, gift vouchers and loyalty points. The server works out every amount from the order. Nothing is deleted.' },
            { target: button('New return'), rev: 2, title: 'Make a return', body: '1. Press New return and type the order number from the receipt.\n2. Type the quantity coming back per product, and pick Back to stock or Damaged.\n3. Say why it came back and pick how the money goes back. For cash, pick the open till it comes from; that till is expected to hold less.\n4. Save. A refund above the amount in Settings waits for approval.' },
            { target: button('Sell a voucher'), title: 'Sell a voucher', body: 'Press Sell a voucher, type its value and how it was paid, and save. Give the customer the code, or press Voucher slip PDF to print it. Whoever has the code can spend it at the till.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'Returns, vouchers, loyalty and settings', body: 'Vouchers lists what each voucher still holds. Loyalty lists customers and their points. Settings sets the loyalty rules and the refund amount that needs approval.' },
            { target: button('Approve', 'body'), section: 'A return', data: true, title: 'Decide a refund', body: 'Press Approve or Turn down. Approved at the final rank, the goods come back and the refund posts at once. Nobody approves their own return.' },
            { target: button('Finish', 'body'), section: 'A return', data: true, rev: 2, title: 'Finish a return', body: 'If an approved return could not finish, the reason shows on it. Put that right and press Finish. For a cash refund whose till has closed, pick another open till.' },
            { target: button('Change points', 'body'), data: true, title: 'Change points', body: 'On the Loyalty tab, with Manage loyalty, press Change points, type the points to add (or a minus number to take off) and why. The change is posted to the ledger.' },
            { target: button('Return note PDF', 'body'), section: 'A return', data: true, title: 'Return note PDF', body: 'Press Return note PDF to download the return. The order number opens the order at the till.' },
            guideButton,
        ],
    },

    'front-office': {
        version: 1,
        steps: [
            { title: 'Hotel front office', body: 'Reservations, check-in and check-out, night audit, housekeeping and hotel figures. Each stay keeps its charges on a folio. Nothing is deleted: a cancelled or refunded stay keeps its record and its ledger entries.' },
            { target: button('New reservation'), title: 'Take a reservation', body: '1. Press New reservation.\n2. Pick the guest, the room type, the rate plan and the arrival and departure dates. The nightly rates and the total show before you save.\n3. Pick a room now or later, and book several rooms at once for a group.\n4. Save. A room cannot be held twice for the same night.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'The tabs', body: 'Today lists arrivals, departures and guests in house. Reservations finds any booking. Room board shows two weeks of rooms. Housekeeping holds room states, tasks and lost and found. Reports shows occupancy, average rate and revenue per room.' },
            { target: button('Take a deposit', 'body'), section: 'A reservation', data: true, title: 'Deposits and rooms', body: 'Open a reservation and press Give a room or Take a deposit. A deposit is held on the ledger until check-in, when it moves onto the folio.' },
            { target: button('Check in', 'body'), section: 'A reservation', data: true, title: 'Check in', body: 'Press Check in and fill in the ID document, its number and the keys given. The folio opens for the stay and any deposit moves onto it.' },
            { target: button('Add a charge', 'body'), section: 'A reservation', data: true, title: 'Charges to the room', body: 'Press Add a charge for the minibar. With Check in and out you can also charge laundry and other extras. Charges from the till to the room land on the same folio.' },
            { target: button('Change the rate', 'body'), section: 'A reservation', data: true, title: 'Change the rate', body: 'A rate different from the plan waits for the approvers in Settings, Approval Rules, Hotel front office. Nobody approves their own change.' },
            { target: button('Night audit'), title: 'Night audit', body: 'At the end of the business day press Night audit. It lists arrivals and departures still pending, posts each in-house night to the folios and moves the business day on.' },
            { target: button('Check out', 'body'), section: 'A reservation', data: true, title: 'Check out', body: 'Press Check out, split what is owed between the payments and, for a company booking, the company invoice, then press Settle and check out. Press Download the bill for the PDF.' },
            guideButton,
        ],
    },

    'landed-cost': {
        version: 1,
        steps: [
            { title: 'Landed cost', body: 'Freight, duty and clearing go on the goods they brought in, so you see what those goods really cost. Vendor invoices are checked here before they are paid.' },
            { target: button('Add landed cost'), title: 'Add landed cost', body: '1. Press Add landed cost.\n2. Choose the bill, or enter a new one.\n3. Tick the purchases it belongs to.\n4. Choose to spread it by value, quantity or weight.\n5. Press Work it out and check each share, then post it.' },
            { title: 'Goods already sold', rev: 2, body: 'The share of goods already sold or used goes to the cost of those sales, on the days they were made. Open a landed cost to see where it went. If any of those days is in a locked period, the cost is refused and the message names the dates.' },
            { target: button('Record a vendor invoice'), title: 'Check a vendor invoice', body: 'Press Record a vendor invoice, choose the purchase and enter what the vendor charges. Each line is compared with the order and the receipt. One that does not match is held, and the purchase cannot be paid until an approver decides.' },
            { target: tab('Settings'), title: 'What may differ', body: 'Set how far a quantity and a price may differ before an invoice is held.' },
            guideButton,
        ],
    },
    'recurring-billing': {
        version: 1,
        steps: [
            { title: 'Recurring billing', body: 'Rent, fees and subscriptions invoiced every period, statements for customers, and reminders for late invoices.' },
            { target: button('New schedule'), title: 'Set up a schedule', body: '1. Press New schedule.\n2. Name it and choose how often it bills.\n3. Enter what each customer pays.\n4. Choose the customers, with the day each one starts or stops.\n5. Tick Bill automatically if nobody should have to press a button.' },
            { target: tab('Schedules'), title: 'Bill now', body: 'Open a schedule to see who is billed next and how much, then press Bill now. A customer is billed once for a period, however many times it is pressed.' },
            { target: { text: 'Late invoices', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Late invoices', body: 'Every invoice past its due day, longest first. Send a reminder from here.' },
            { target: tab('Statements'), title: 'Statements', body: 'Choose a customer and dates, then download the PDF or email it. Several customers can be emailed at once.' },
            { target: tab('Reminders and statements'), title: 'Sent by themselves', body: 'Turn on automatic reminders and monthly statements, and choose the days.' },
            guideButton,
        ],
    },
    'delivery-runs': {
        version: 1,
        steps: [
            { title: 'Delivery runs', body: 'One vehicle, one driver and what they take out. Drivers see their own runs here on their phone.' },
            { target: button('Plan a run'), title: 'Plan a run', body: '1. Press Plan a run.\n2. Choose the day, driver and vehicle.\n3. Tick the shipments, or search a POS order by number.\n4. Put the stops in order and save.' },
            { title: 'At each stop', body: 'The driver opens the run and presses Start the run. At each stop, press Record this stop, enter who took the goods, get a signature or a photo, and enter any money collected. If something comes back, say how many and why.' },
            { title: 'Back at base', body: 'The driver presses I am back. Someone else presses Count and close, counts the cash and checks the goods that came back. Missing cash becomes a debt of the driver, or goes to the account you pick where staff are not charged for shortages.', rev: 2 },
            guideButton,
        ],
    },
    'cost-lines': {
        version: 1,
        steps: [
            { title: 'Cost lines', body: 'Labels that follow money: a project, a site, a fund, a class. Once added here, they show on expenses, bills, purchases, sales documents, journals, assets, stock issues and folio charges.' },
            { target: button('Add a type'), title: 'Add a type', body: '1. Press Add a type.\n2. Name it, for example Project or Fund.\n3. Choose where it has to be filled in: nowhere, on every cost, or on the accounts you pick.\n4. Save it.' },
            { target: button('Add a cost line'), title: 'Add its values', body: 'Press Add a cost line, choose the type and name it, for example Lekki site. Open one later to change it, or to close it so it takes no new postings.' },
            { target: tab('Pay'), title: 'Split pay', body: 'Charge someone\u2019s pay to one or several cost lines by percentage, from the month you choose.' },
            { target: tab('Reports'), title: 'Reports', body: 'Profit and loss with a column for each cost line, a trial balance for one of them, and what was spent against its budget. Press a figure to see the entries behind it.' },
            guideButton,
        ],
    },
    budgets: {
        version: 1,
        steps: [
            { title: 'Budgets', body: 'What you plan to spend, what was spent, and what is on order.' },
            { target: button('New budget'), title: 'Write a budget', body: '1. Press New budget and name it.\n2. Set its dates, and whether amounts are for each month, quarter or periods of your own.\n3. Choose what happens when spending goes over: only report it, warn, or stop it.\n4. Add a line for each account, with a cost line if you use them.\n5. Save it, then send it for approval.' },
            { title: 'Going over', body: 'A budget is checked when an expense, a vendor bill or a purchase order is saved. One that warns can still be saved. One that stops asks for a reason and goes to an approver.' },
            { target: { text: 'Requests to go over', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Requests to go over', body: 'Requests to spend more than the budget holds. Open one to approve it or turn it down. Nobody approves their own below the final rank.' },
            { target: button('Revise', 'body'), section: 'A budget', data: true, title: 'Revise a budget', body: 'Press Revise to change the figures. The old version stays in force until the new one is approved, and every version is kept.' },
            guideButton,
        ],
    },
    'asset-care': {
        version: 1,
        steps: [
            { title: 'Asset custody and maintenance', body: 'Who has each asset, what its meter reads and when its next service is due.' },
            { target: button('Hand over an asset'), title: 'Hand over an asset', body: '1. Press Hand over an asset.\n2. Choose the asset, and the person, place or vehicle it goes to.\n3. Enter the condition and who received it.\n4. Take a signature, a photo, or both, then save.' },
            { target: tab('Handovers'), title: 'Take it back', body: 'Press Take it back when an asset returns, and say what condition it is in. Every handover is kept.' },
            { target: { text: 'Service plans', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Service plans', body: 'Set how often an asset is serviced, by date, by meter or whichever comes first. Overdue ones are listed first.' },
            { target: { text: 'Work orders', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Work orders', body: 'Open one from a plan or for a repair. List the parts and people, add bills, then press Finish. Parts leave stock on that day and the plan moves to its next date.' },
            { target: tab('Meter readings'), title: 'Meter readings', body: 'Record kilometres or hours. A wrong reading is taken out with a reason and stays in the list.' },
            guideButton,
        ],
    },
    projects: {
        version: 1,
        steps: [
            { title: 'Projects and timesheets', body: 'Each job with its people, tasks, hours, cost and billing. You see the projects you are on or manage.' },
            { target: button('New project'), title: 'Start a project', body: '1. Press New project.\n2. Name it, choose the client, the manager and the dates.\n3. Add its people and milestones, and say how it is billed.\n4. Save it. A cost line is made with it, so spending can be tagged with the project.' },
            { target: button('Log hours'), title: 'Log hours', body: '1. Press Log hours.\n2. Choose the day, project and task, and enter the hours.\n3. Say whether the client is billed for them.\n4. Send them for approval, or untick that and send the week later.' },
            { target: { text: 'Hours to approve', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Approve hours', body: 'Hours sent on projects you manage. Approve them, or send them back with a reason. Nobody approves their own.' },
            { target: tab('Rate cards'), title: 'Rate cards', body: 'What clients pay for an hour: one usual rate, and one for each role that differs.' },
            { target: button('Bill it', 'body'), section: 'A project', data: true, title: 'Bill the client', body: 'Open a project and press Bill it. Approved hours, finished milestones or part of the fee go on one invoice in Customers and Vendors. The same hours are never billed twice.' },
            { target: tab('Reports'), title: 'Reports', body: 'Project profit, how busy people were, work not billed yet, and overdue milestones.' },
            guideButton,
        ],
    },
    sites: {
        version: 1,
        steps: [
            { title: 'Construction sites', body: 'Materials, crew, plant, subcontractors and certificates for each site, and what it costs against the bill of quantities.' },
            { target: button('New site'), title: 'Start a site', body: '1. Press New site and enter the client, dates and people.\n2. Choose the stock location it keeps materials in, or make a new one.\n3. Enter the retention the client holds.\n4. Save it, then open it and write the bill of quantities.' },
            { target: tab('Materials'), title: 'Materials', body: 'Ask for materials here. Once approved, the store sends them to the site. Record what the work used, and its cost goes on the site.' },
            { target: tab('Crew'), title: 'Crew', body: 'Record who worked each day. At the end of the month press Send a month to payroll, and the pay is shared between sites by days.' },
            { target: tab('Plant'), title: 'Plant', body: 'Record the hours a machine worked, and the site is charged for it.' },
            { target: tab('Subcontracts'), title: 'Subcontracts', body: 'Agree rates and retention, pay an advance, and measure the work. Each measure posts a vendor bill, less retention and the advance being recovered.' },
            { target: button('Make a certificate', 'body'), section: 'A site', data: true, title: 'Certificates', body: 'Open a site and press Make a certificate. Enter the work done to date, and the client is invoiced for what is new, less retention.' },
            { target: tab('Diary'), title: 'Site diary', body: 'Weather, what happened and photos, one entry at a time.' },
            { target: tab('Reports'), title: 'Reports', body: 'Profit of each site, retention held and owed, and cost against every item of the bill of quantities.' },
            guideButton,
        ],
    },
    grants: {
        version: 1,
        steps: [
            { title: 'Grants and distributions', body: 'Grants with their money, budgets and donor reports, and what was given to the people they are for.' },
            { target: button('New grant'), title: 'Add a grant', body: '1. Press New grant and choose the donor.\n2. Enter the amount, the dates and whether it may be spent on anything.\n3. Add tranches, report dates and the budget.\n4. Save it, then approve its budget in Budgets.' },
            { target: button('Restricted accounts'), title: 'Restricted accounts', body: 'Choose the expense accounts that always have to name a grant.' },
            { target: tab('Money received'), title: 'Money received', body: 'Record each payment from a donor. Money on a restricted grant waits in deferred income until it is spent.' },
            { target: tab('Beneficiaries'), title: 'Beneficiaries', body: 'Register people one by one, or bring in a list from Excel.' },
            { target: tab('Distributions'), title: 'Distributions', body: 'Record what was given, from which grant, and tick who received it. The register downloads with a space for signatures.' },
            { target: button('Donor report', 'body'), section: 'A grant', data: true, title: 'Donor report', body: 'Open a grant and press Donor report. Choose the dates and download it as PDF or Excel.' },
            guideButton,
        ],
    },
    fleet: {
        version: 1,
        steps: [
            { title: 'Fleet and haulage', body: 'Vehicles, drivers and their papers, trips, fuel, and what each trip earns.' },
            { target: tab('Vehicles'), title: 'Vehicles', body: 'Add the assets that go on the road, with the papers of each and when they run out. You are emailed before they do.' },
            { target: tab('Routes and rates'), title: 'Routes and rates', body: 'The distance, the allowance of the driver, and the rate for a trip, a tonne or a kilometre.' },
            { target: button('Plan a trip'), title: 'Run a trip', body: '1. Press Plan a trip and choose the vehicle, driver, route and client.\n2. Open it and press It has left.\n3. Press It is delivered, and add photos of the signed waybill.' },
            { target: button('Settle the cash', 'body'), section: 'A trip', data: true, title: 'The cash of the driver', body: 'Give cash before the trip. Settle it after, with what was spent and brought back. A difference stays on the driver.' },
            { target: { text: 'Fuel', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Fuel', body: 'Log fuel with the odometer. Kilometres to a litre are worked out between two full tanks.' },
            { target: { text: 'Bill haulage', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Bill haulage', body: 'Choose the delivered trips of a client in a period and post one invoice for them.' },
            guideButton,
        ],
    },
    farm: {
        version: 1,
        steps: [
            { title: 'Farm', body: 'Crop and livestock cycles, what goes into them, and harvests that go into stock at what they cost.' },
            { target: tab('Fields and pens'), title: 'Fields and pens', body: 'Start here. Add the places where you grow and raise, with their size.' },
            { target: button('Start a cycle'), title: 'Start a cycle', body: '1. Press Start a cycle.\n2. Choose crop, livestock or fish, and where it is.\n3. Add what it produces and how much you expect.\n4. Save it. It then gathers its own cost.' },
            { target: tab('Inputs'), title: 'Inputs and hours', body: 'Record seed, feed and medication taken from stock, and the hours of people and machines.' },
            { target: tab('Harvests'), title: 'Harvests', body: 'A harvest goes into stock at what the cycle has cost for it. Tick the last one so it takes all the cost left.' },
            { target: tab('Livestock register'), title: 'Livestock register', body: 'Births, deaths, moves between batches and counts.' },
            { target: tab('Reports'), title: 'Reports', body: 'Cost by cycle, yield a hectare, and margin by product.' },
            guideButton,
        ],
    },
    manufacturing: {
        version: 1,
        steps: [
            { title: 'Work orders and material planning', body: 'What goes into each product, work orders from materials to finished goods, and a plan of what to make and buy.' },
            { target: tab('Work centres'), title: 'Work centres', body: 'What an hour of labour and overhead costs in each place of work. Settings is here too, with the quality check.' },
            { target: tab('Bills of materials'), title: 'Bills of materials', body: 'List the materials for one batch, then put it in use. One in use does not change; make a new version from it.' },
            { target: button('New work order'), title: 'Run a work order', body: '1. Press New work order, choose the product and how many.\n2. Release it, then issue the materials.\n3. Record the hours.\n4. Receive the output, in parts if you like, with what was scrapped.\n5. Close it when nothing more is coming.' },
            { target: { text: 'To check', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Quality check', body: 'Output waits here and cannot be sold until someone passes it.' },
            { target: tab('Material planning'), title: 'Material planning', body: 'Compares orders and restock levels with stock, purchases on the way and open work orders. Make work orders from it.' },
            { target: tab('Reports'), title: 'Reports', body: 'Actual against standard cost, yield, and scrap by reason.' },
            guideButton,
        ],
    },
    school: {
        version: 1,
        steps: [
            { title: 'School', body: 'Students, guardians, fees, attendance, marks and report cards. Teachers see the classes they teach.' },
            { target: tab('Classes and terms'), title: 'Classes and terms', body: '1. Press Settings for the tests, exams and grade bands.\n2. Press New term for each term of the session.\n3. Press New class, and add its subjects and teachers.' },
            { target: tab('Guardians'), title: 'Guardians', body: 'Add guardians before their children. Each one becomes a customer, so fees and statements go to them.' },
            { target: button('New application'), title: 'Students', body: 'A student starts as an application. Offer a place, then enrol them into a class.' },
            { target: tab('Fees set'), title: 'Set the fees', body: 'What each class pays in a term, with extras that only some students take.' },
            { target: button('Bill a class'), title: 'Bill a class', body: 'Press it, choose the class and term, look at the list and post it. A student who joins later is billed the next time you press it.' },
            { target: { text: 'Discounts', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Discounts and scholarships', body: 'Ask for one with a reason. It comes off bills only after someone else approves it.' },
            { target: tab('Class work'), title: 'Attendance, marks and report cards', body: 'Choose a class. Mark who is here, enter marks for each subject, then issue the report cards and print them all in one file.' },
            { target: tab('Reports'), title: 'Reports', body: 'Fee collection by class, overdue fees, discounts, attendance and results.' },
            guideButton,
        ],
    },
    clinic: {
        version: 1,
        steps: [
            { title: 'Clinic', body: 'Patients, visits, pharmacy, laboratory, wards, billing and claims. You see the parts you were given. Health records open only to clinical staff, and every opening is logged.' },
            { target: tab('Services and schemes'), title: 'Services and schemes', body: 'Start here. Add what you charge for, then the health schemes with their agreed prices and what the patient pays.' },
            { target: button('Register a patient'), title: 'Register a patient', body: '1. Press Register a patient.\n2. Enter their details, next of kin and who pays.\n3. Read the consent to them and tick that they agree.' },
            { target: tab('Appointments'), title: 'Appointments', body: 'Book a day and time with a member of staff. Check the patient in from here when they come.' },
            { target: button('Check a patient in'), title: 'A visit', body: 'Check the patient in and the consultation goes on the bill. Everything done after that adds to it.' },
            { target: button('Open the clinical record', 'body'), section: 'A visit', data: true, title: 'The clinical record', body: 'Vital signs, notes, diagnoses, prescriptions and tests. Nothing written here can be erased. A correction keeps the first entry.' },
            { target: { text: 'Pharmacy', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Pharmacy', body: 'Open a prescription and press Dispense. The drugs leave stock and go on the bill.' },
            { target: { text: 'Laboratory and imaging', within: '.mainview', kind: '[role=tab], .ux-tabs button' }, title: 'Laboratory and imaging', body: 'Open a request and enter the result, with pictures if there are any.' },
            { target: tab('Wards'), title: 'Wards', body: 'Beds, who is in them, and moves. Nights are charged when you discharge or when you press Charge nights.' },
            { target: button('Bill the visit', 'body'), section: 'A visit', data: true, title: 'Bill the visit', body: 'The bill splits between the patient and the company or scheme. The patient pays, and the rest is invoiced.' },
            { target: tab('Claims'), title: 'Claims', body: 'Put billed visits of a scheme on one claim, print it, and record what they refuse and what they pay.' },
            { target: tab('Who opened records'), title: 'Who opened records', body: 'Every opening and printing of a health record. Review it once a month and write down what you found.' },
            { target: tab('Reports'), title: 'Reports', body: 'Revenue by department, payer and service, claims outstanding, consumables and bed use.' },
            guideButton,
        ],
    },
    forecourt: {
        version: 1,
        steps: [
            { title: 'Forecourt', body: 'The pumps by their meters, the tanks by their dips, and what the two say about each other. Attendants keep selling at the till as before.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'The tabs', body: 'Shifts holds the meter readings of each attendant. Tanks and dips holds the levels and deliveries. Wet stock compares them. Prices keeps every price change. With Set up Forecourt you also see Fleet and Setup.' },
            { title: 'Set it up in this order', body: '1. Add each tank with its fuel, its place in Inventory, how much it holds and its calibration table.\n2. Add the pumps.\n3. Add the nozzles with what each meter reads now.\n4. Record a first dip of each tank. Reconciliation starts from it.' },
            { target: button('Open a shift'), title: 'Open a shift', body: 'The attendant starts their POS session at the till first. Then press Open a shift, pick them, tick their nozzles and check each reading. If a meter moved since it was last read, someone with Set up Forecourt opens the shift and says why.' },
            { title: 'Close it and check the till', body: 'Press the shift number, record any pump test, then press Close shift and enter each reading. The shift then shows the litres the till did not ring up. Ring up the difference puts them on one cash order in the attendant\u2019s session, so they are in what the attendant counts at the end.' },
            { title: 'Deliveries', body: 'On Tanks and dips, press Start a delivery and dip before unloading. Press Second dip when it is done, and give the purchase number and litres. The goods must be received in Purchase first; you can link the purchase later.' },
            { title: 'Wet stock', body: 'On Wet stock, press a tank to compare its last dip with the opening dip, the deliveries and the meters. A variance outside the tolerance needs an explanation. Stock changes only when it is approved.' },
            { title: 'Prices', body: 'On Prices, press Change a price. Every meter selling that fuel is read as the price changes, so the litres before it stay at the old price.' },
            guideButton,
        ],
    },

    controlled: {
        version: 1,
        steps: [
            { title: 'Controlled products', body: 'Products sold only with a prescription, and the register of every movement of them. Nothing here changes products that are not marked.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'The tabs', body: 'Register lists every movement. Controlled products lists the marked products. Classes sets the register classes. Changes shows who marked what and why.' },
            { target: field('From'), title: 'The register', body: 'Pick the dates, and a class or product if you like, then press Show these dates. Each row shows the movement, who made it, the document, the prescription and prescriber for a sale, and the balance after it.' },
            { target: button('Register PDF'), title: 'Download the register', body: 'Press Register PDF for the rows shown, in the same design as every other PDF.' },
            { target: button('Mark a product'), data: true, title: 'Mark a product', body: 'With Mark controlled products, press Mark a product, pick it and its class, and say why. Remove the mark takes it off, also with a reason. Product forms never change the mark.' },
            { title: 'At the till', body: 'Adding a controlled product asks for the prescription number and prescriber, once per line. Without Sell controlled products the till refuses it, and so does the server. Sales documents do not take controlled products.' },
            guideButton,
        ],
    },

    kitchen: {
        version: 1,
        steps: [
            { title: 'Kitchen', body: 'Orders from the till by station, recipes with what each dish costs, and wastage. The till and its printed slips work as before.' },
            { target: { text: '', within: '.mainview', kind: '[role=tablist]' }, title: 'The tabs', body: 'Display shows the tickets. Recipes and Stations show to people who set recipes. Wastage shows to people with Adjustments in Inventory.' },
            { target: { text: 'New', within: '.mainview', kind: 'h3' }, title: 'Tickets', body: 'A ticket is one order\'s dishes for one station, with the table and how long it has waited. Press Start cooking, then Ready, then Served. A ticket waiting 20 minutes or more is outlined in red. The display refreshes by itself.' },
            { target: button('All stations'), title: 'Pick a station', body: 'With more than one station, press a station to show only its tickets, on that station\'s screen.' },
            { target: button('New recipe'), data: true, title: 'Recipes', body: 'Press New recipe, pick the dish and list what one portion uses. From then on, selling it takes those ingredients out of the place it is sold from, and the sale costs what they cost. Food cost shows against the price. Stop using turns a recipe off; nothing is deleted.' },
            { target: button('Change stations'), data: true, title: 'Stations', body: 'Name each station, such as Kitchen, Grill or Bar, and tick the product categories it makes.' },
            { target: button('Record wastage'), data: true, title: 'Wastage', body: 'Pick what was wasted, how much and why. A dish is written off as its ingredients. It goes to Inventory as a damage and loss note and waits for its approvals there.' },
            guideButton,
        ],
    },

    purchase: {
        version: 2,
        steps: [
            { title: 'Purchases', body: 'Order from vendors, receive the goods into stock and record what you paid.' },
            { target: button('New purchase'), title: 'Record a purchase', body: '1. Press New purchase.\n2. Pick the Department, Vendor (or Add a vendor), who handled it, the Category and where the goods go.\n3. Set the Date, then fill in quantity, unit and price for each product bought. Only lines filled in shows just those.\n4. Press Record purchase. It goes for approval if your rules ask for it.' },
            { title: 'From order to paid', rev: 2, body: 'A purchase moves through ordered, approved, received, invoiced and paid. Open it to receive the goods, all at once or in parts. Where your workspace buys in two steps, the vendor\'s invoice is recorded after the goods are in, and payments go against the invoice.' },
            { target: { text: 'Waiting for invoice', within: '.mainview' }, title: 'Waiting for invoice', body: 'Goods received with no vendor invoice yet, at the cost expected. Nothing is owed for them until the invoice is recorded.' },
            { target: field('Dates by'), title: 'Which date to filter by', body: 'Choose whether the dates filter by the day it was ordered, approved, received or last paid.' },
            { target: field('From'), title: 'Dates and filters', body: 'Set From and To, use Filters for vendor, place or status, then press Apply filters.' },
            { target: button('Print report'), title: 'Print and export', body: 'Press Print report, or Export for a spreadsheet.' },
            ...inTab('Purchases', [{ target: tab('Purchases'), title: 'Purchases', body: 'Each purchase with its stage. Open one to receive it, pay it or see what it posted.' }]),
            ...inTab('Requests', [{ target: tab('Requests'), title: 'Requests', body: 'Purchases waiting for approval. Open one to approve or decline it.' }]),
            { target: button('Receive goods', 'body'), section: 'A purchase', rev: 2, title: 'Receive goods', body: '1. Open an approved purchase order and press Receive goods.\n2. Enter what arrived.\n3. If some did not come, keep Keep the rest on order ticked. The rest moves to an order of its own.\n4. If you may do both steps and the invoice came too, tick The invoice came with the goods.\n5. Post it. Stock goes up at the cost on the lines.' },
            { target: button('Record invoice', 'body'), section: 'A purchase', title: 'Record the invoice', body: '1. Press Record invoice and enter the number and date on the vendor\'s invoice.\n2. Change each quantity and amount to what the invoice says. Other received purchases from the vendor can go on the same one.\n3. Check the expected cost against the actual cost, and post it. A difference is posted on the stock, and on any sale already made from it.' },
            { target: button('Pay invoice', 'body'), section: 'A purchase', title: 'Pay an invoice', body: 'Press Pay invoice and enter all or part of what is owed. Each payment shows against the invoice.' },
            { target: button('Close order', 'body'), section: 'A purchase', title: 'Close an order', body: 'For goods that are not coming. Press Close order and say why. It stays on record, and Open order again brings it back.' },
            { target: button('Pay vendor', 'body'), section: 'A purchase', rev: 2, title: 'Pay vendor', body: 'For purchases received and invoiced together. Press Pay vendor, pick the payment method and amount, and post it. What is still owed shows on the purchase.' },
            { target: button('Post purchase', 'body'), section: 'A purchase', title: 'Post a purchase', body: 'If an approved purchase could not post on its own, the reason is shown. Fix it and press Post purchase.' },
            { target: button('Change and send again', 'body'), section: 'A request', title: 'Change and send again', body: 'When your request is rejected, the reason is shown. Press Change and send again, fix it and send it for approval again.' },
            { target: button('Remove request', 'body'), section: 'A request', title: 'Remove a request', body: 'A request not yet approved can be removed. Nothing was recorded from it, and a new one can be sent at any time.' },
            { target: button('Delete order', 'body'), section: 'A purchase', title: 'Delete an order', body: 'A purchase order with no goods received can be deleted. No stock or accounts change, and it cannot be brought back.' },
            { target: button('Reverse', 'body'), section: 'A purchase', title: 'Reverse a receipt', body: 'For admins. Reversing a receipt takes the goods received back out of stock, and the purchase waits for its goods again. It stays on record with its stock history. Money already paid stays recorded against it.' },
            { target: button('Set up locations', 'body'), section: 'A purchase', title: 'No place to receive into', body: 'Goods need a place to arrive. Press Set up locations to add one in Settings.' },
            { target: button('Put back the approved lines', 'body'), section: 'A purchase', title: 'More than was approved', body: 'If the goods come to more than was approved, press Put back the approved lines, or send the change for approval.' },
            { target: button('Count the stock', 'body'), section: 'A purchase', title: 'Stock was below zero', body: 'If stock was below zero when the goods came in, press Count the stock to count it and put it right.' },
            { target: { text: 'Cost lines', within: 'body', kind: 'legend' }, section: 'A new purchase', title: 'Cost lines', body: 'Say which project, site or fund this belongs to. Only shown where Cost lines is part of the workspace.' },
            guideButton,
        ],
    },

    expenses: {
        version: 2,
        steps: [
            { title: 'Expenses', body: 'Running costs that are not stock, such as rent, fuel or repairs.' },
            { target: button('New expense'), rev: 2, title: 'Record an expense', body: '1. Press New expense.\n2. Pick the Department, who it was Paid to, who handled it, the Category and the expense date.\n3. Under What it was for, add a line per item with quantity and unit price.\n4. Under How it was paid, pick the account Paid from; Split across another method if it was paid two ways. Where VAT is on, it starts with the VAT of the Category; choose VAT inclusive only if the receipt shows VAT.\n5. Press Record expense. It goes for approval if your rules ask for it.' },
            { target: field('Dates by'), title: 'Which date to filter by', body: 'Filter by the expense date, the day it was approved or the day it was recorded.' },
            { target: field('From'), title: 'Dates and filters', body: 'Set From and To, use Filters for account, place or status, then press Apply filters.' },
            { target: button('Print report'), title: 'Print and export', body: 'Press Print report, or Export for a spreadsheet.' },
            ...inTab('Expenses', [{ target: tab('Expenses'), title: 'Expenses', body: 'Each expense with its account and status. Open one to see the receipt and what it posted.' }]),
            ...inTab('Requests', [{ target: tab('Requests'), title: 'Requests', body: 'Expenses waiting for approval. Open one to approve or decline it.' }]),
            { target: button('Change and send again', 'body'), section: 'An expense', title: 'Change and send again', body: 'When your expense is rejected, the reason is shown. Press Change and send again, fix it and send it for approval again.' },
            { target: button('Remove request', 'body'), section: 'An expense', title: 'Remove a request', body: 'An expense not yet approved can be removed. Nothing was recorded from it.' },
            { target: button('Post expense', 'body'), section: 'An expense', title: 'Post an expense', body: 'If an approved expense could not post on its own, the reason is shown. Fix it and press Post expense.' },
            { target: button('Reverse expense', 'body'), section: 'An expense', title: 'Reverse an expense', body: 'For admins. Press Reverse expense and give a reason. Reversing entries are posted and the expense stays on record, marked reversed.' },
            { target: { text: 'Cost lines', within: 'body', kind: 'legend' }, section: 'A new expense', title: 'Cost lines', body: 'Say which project, site or fund this belongs to. Only shown where Cost lines is part of the workspace.' },
            guideButton,
        ],
    },

    // Business Central: one tour per page (?tab=), like HRM. Each page and
    // each button on it only shows for people whose BC access allows it, so
    // steps for the rest are passed over.
    'business-central': {
        version: 2,
        steps: [
            { title: 'Business Central', body: 'This module reads your Microsoft Dynamics Business Central company and shows it here: a dashboard, transactions, reports, bank matching, e-invoicing and the checks behind them.\nEach page has its own entry in the side menu, and you only see the pages your Business Central access allows.' },
            { common: true, target: { text: 'BC dashboard', within: 'nav.nav-list', kind: 'a, button' }, title: 'The Business Central pages', body: 'Open any page from the side menu. Each one has its own short tour the first time you open it.' },
            { target: { text: 'Quick period', within: '.mainview', kind: 'select' }, title: 'Pick a period', body: 'Pick a quick period, then press Apply: today or yesterday, this or last week, the last 7 or 30 days, this or last month, this or the previous quarter, any of the four quarters of this year, the year to date, last year, or any earlier year with data.\nThe server works these periods out for the whole company and for each branch ahead of time and saves them, so they open at once. Each time a sync finishes they are worked out again; until then you see the saved figures with a note saying they are being brought up to date.' },
            { target: heading('Profit for the period'), title: 'Profit for the period', body: 'Revenue less costs for the period at the top of the page. Press a figure to open the report it comes from, such as the income statement for this month or the year.' },
            { target: heading('Monthly performance'), title: 'Monthly performance', body: 'Each month of the year side by side. Hover a month to see its sales, cost and margin; switch to Table to read the same figures as numbers.' },
            { target: heading('Where the money goes'), title: 'Where the money goes', body: 'Your largest expense accounts for the period, with their share of the total. Press one to open its postings.' },
            { target: heading('Cost of goods sold'), title: 'Cost of goods sold', body: 'Shows how cost of sales was worked out: the item ledger at cost against the general ledger, so a gap between them stands out.' },
            { target: heading('At or below reorder point'), title: 'Reorder point', body: 'Items with stock at or under their reorder point, with what is on hand and what is needed.' },
            { target: heading('Stock with no sales'), title: 'Stock that is not moving', body: 'Items with no sales or use in the period, and when each last moved out. Use it to decide what to stop buying.' },
            { target: heading('Where to focus'), title: 'Where to focus', body: 'Short notes worked out from your figures, such as a margin that dropped.' },
            { target: heading('Your most opened reports'), title: 'Your reports', body: 'The reports you open most, one press away.' },
            { target: heading('Arrange the dashboard'), title: 'Arrange the dashboard', body: 'Choose which cards show and in what order. Your layout is kept for you only.' },
            { target: button('Ask Epsilon about these figures'), title: 'Ask Epsilon about these figures', body: 'Opens Epsilon with a question about this dashboard, for the period and branches you picked, already typed in. Send it as it is or change it first. Epsilon reads the same figures you see here and nothing your access leaves out.' },
            { target: button('Ask Epsilon for a financial analysis'), title: 'Ask Epsilon for a financial analysis', body: 'Asks Epsilon to read the period as a finance lead would: margins, expenses, how long cash is tied up in stock and what customers owe, whether cash covers what is owed, what to watch and what to do. Every ratio is worked out on the server from your figures. Anything marked estimate is a projection.' },
            { common: true, target: button('Sync now'), title: 'Sync', body: 'Reads the latest records from Business Central. Rebuild summaries works every figure out again from the stored copy.' },
            { common: true, target: button('Read everything again'), title: 'Read everything again', body: 'Press Read everything again to read every record from Business Central again, for example after the stored copy was cleared.' },
            guideButton,
        ],
    },

    'bc-transactions': {
        version: 1,
        page: pageTitle('Transactions'),
        steps: [
            { title: 'Transactions', body: 'Sales and purchases from Business Central, line by line, with a check for sales that look entered twice.' },
            { target: heading('Transaction history'), rev: 2, title: 'Transaction history', body: 'Item movements for the period you pick in the filter bar: purchases, sales, transfers, adjustments and production, each with its quantity and value. Quick period beside the dates sets the period in one pick, from today to any earlier year, and names the period when the dates you typed match one.' },
            { target: button('Purchases'), title: 'Open one kind', body: 'Press a kind, such as Purchases or Sales, to list its lines. Open a line to see the document it belongs to.' },
            { target: button('Possible duplicate sales'), title: 'Possible duplicate sales', body: 'Sales with the same customer, items and amount close together. Check each one in Business Central before correcting it there.' },
            { target: button('Open as a list'), title: 'Open as a list', body: 'Shows the movements as one list you can sort, filter and export.' },
            guideButton,
        ],
    },

    'bc-reports': {
        version: 1,
        page: pageTitle('Reports'),
        steps: [
            { title: 'Reports', body: 'Financial and stock reports built from your Business Central data. The reports you see depend on your access.' },
            { target: field('Search reports'), title: 'Find a report', body: 'Type part of a report name to find it, then press it to run it for the period you pick.' },
            { target: heading('Your pinned reports'), title: 'Pinned reports', body: 'Pin a report you use often and it stays at the top of this page.' },
            { title: 'Running a report', body: 'Pick the period and any filters, then run it. A finished report can be saved as Excel or PDF, and its figures open the postings behind them.' },
            { title: 'Quick periods open at once', body: 'Beside the dates, Quick period sets the period in one pick: today, yesterday, this or last week, the last 7 or 30 days, this or last month, this or the previous quarter, any quarter of this year, the year to date, last year or an earlier year.\nWith a stored copy, the server works every report out ahead of time for these periods as it opens and saves the result, so it opens at once. Periods that end today are worked out again after each sync. Older ones are refreshed once a day, and when you open one saved before the latest sync it shows straight away and updates a few seconds later. A report run with other filters is saved the first time anyone runs it.' },
            { target: button('Ask Epsilon about this report'), title: 'Ask Epsilon about this report', body: 'With a report open, this asks Epsilon what it shows and what stands out, for the period and filters you ran it with. Epsilon runs the report itself under your access, and can list the entries behind any figure.' },
            { target: button('Ask Epsilon about these differences'), data: true, title: 'Ask Epsilon about these differences', body: 'After a reconciliation, asks Epsilon to explain each difference, its likely cause and how to settle it.' },
            { target: button('How to build a report'), title: 'How to build a report', body: 'Press How to build a report for every step of the report form with two worked examples. Press Start building to close it and begin.' },
            guideButton,
        ],
    },

    'bc-bank': {
        version: 1,
        page: pageTitle('Bank statements'),
        steps: [
            { title: 'Bank statements', body: 'Match a bank statement against what is posted in Business Central, so missing or wrong postings show up.' },
            { target: heading('Match a bank statement'), title: 'Match a statement', body: '1. Pick the bank account and the period.\n2. Upload the statement file from your bank.\n3. Check of the file shows whether every line was read.' },
            { target: field('Bank account'), title: 'Bank account and period', body: 'The Business Central bank account the statement belongs to, and the dates it covers.' },
            { target: field('Statement file'), title: 'Statement file', body: 'The spreadsheet or CSV from your bank.' },
            { target: heading('Results of the match'), title: 'Results', body: 'Matched lines, lines on the statement but not posted, lines posted but not on the statement, and amounts that do not agree. Post or correct the gaps in Business Central.' },
            guideButton,
        ],
    },

    'bc-einvoice': {
        version: 1,
        page: pageTitle('E-Invoicing'),
        steps: [
            { title: 'E-Invoicing', body: 'Sends your sales invoices to the NRS e-invoicing service and keeps what NRS answered.' },
            { target: tab('Invoices'), title: 'Invoices', body: 'Every invoice with its NRS status. Search, select several and send or check them together. Open one to see its lines, what is missing and what was said to NRS.' },
            { target: button('Fix what is missing'), title: 'Fix what is missing', body: 'An invoice NRS cannot take yet lists what is missing, such as a customer tax ID. Fill it in, then send it again.' },
            { target: button('Check with NRS'), title: 'Check with NRS', body: 'Asks NRS for the latest status of the selected invoices.' },
            { target: button('Leave out'), title: 'Leave out and bring back', body: 'Leave out an invoice that should not go to NRS. Bring back undoes it.' },
            { target: tab('Add invoices'), title: 'Add invoices', body: 'Invoices not from Business Central: type one in, or upload a spreadsheet of them.' },
            { target: tab('Activity'), title: 'Activity', body: 'Every call made to NRS with its answer and time, for checking what happened to an invoice.' },
            { target: tab('Setup'), title: 'Setup', body: 'Your business details as they appear on every invoice, the NRS keys and how to get them, and what runs by itself.' },
            guideButton,
        ],
    },

    'bc-changes': {
        version: 1,
        page: pageTitle('Changes'),
        steps: [
            { title: 'Changes', body: 'What changed in Business Central since the last sync, compared with the stored copy: records added, changed and removed. Open a change to see the before and after.' },
            guideButton,
        ],
    },

    'bc-accountability': {
        version: 1,
        page: pageTitle('Accountability'),
        steps: [
            { title: 'Accountability', body: 'Differences found by reconciliation, such as stock counted short, and who is responsible for them. A difference is either corrected or charged to the people responsible.' },
            { target: button('Ask Epsilon about this period'), title: 'Ask Epsilon about this period', body: 'Asks Epsilon to sum up the dates above: differences still to review, what is in correction, what was charged and what staff still owe.' },
            ...inTab('Differences', [
                { target: tab('Differences'), title: 'Differences', body: 'Each difference with what was entered, what Business Central holds and what it is worth. Open one to decide what happens to it.' },
                { title: 'Settling a difference', body: 'If it can be corrected: pick who will correct it and what has to be posted. It stays In correction until the posting is made.\nIf it cannot: choose the people responsible, how the amount is split between them and from which payroll it is taken, with a reason.' },
            ]),
            ...inTab('Charges', [
                { target: tab('Charges'), title: 'Charges', body: 'What each employee was charged, what payroll has taken and what is still owed. Lower the share or cancel what is still owed, with a reason kept in the history.' },
            ]),
            ...inTab('Records checked', [
                { target: tab('Records checked'), title: 'Records checked', body: 'Every reconciliation by person and department: how many agreed and how many found differences.' },
            ]),
            guideButton,
        ],
    },

    'bc-data': {
        version: 1,
        page: pageTitle('Data', false),
        steps: [
            { title: 'Data sync', body: 'How the copy of your Business Central data is kept up to date.' },
            { target: field('Automatic sync'), title: 'Automatic sync', body: 'Turn on to read changes from Business Central on a schedule.' },
            { target: heading('Recent runs'), title: 'Recent runs', body: 'Each sync with who started it, how long it took and the rows read, new, changed and removed. A failed run shows why.' },
            { target: heading('Storage and speed'), title: 'Storage and speed', body: 'How much is stored and the tables that are out of step with Business Central.' },
            guideButton,
        ],
    },

    'bc-connection': {
        version: 1,
        page: pageTitle('Connection'),
        steps: [
            { title: 'Connection', body: 'The Business Central company this workspace reads from. Admins only.' },
            { target: heading('Company and data'), title: 'Company and data', body: 'The server, company and how data is read: live each time, or from a stored copy kept in step by syncs.' },
            { target: heading('Published pages'), title: 'Published pages', body: 'The Business Central pages and queries this module reads. A missing one shows here with how to publish it.' },
            { target: heading('Remove connection'), title: 'Remove connection', body: 'Disconnects this company. Stored data is kept for the history.' },
            guideButton,
        ],
    },

    'bc-access': {
        version: 1,
        page: pageTitle('Access'),
        steps: [
            { title: 'Access', body: 'Who may use Business Central here, and what each person may open and do. Admins only.' },
            { target: field('Search users'), title: 'Find a user', body: 'Search by name, then open the person to change their access.' },
            { title: 'Setting someone\u2019s access', body: '1. Tick the pages they may open.\n2. Tick what they may do, such as run a sync.\n3. Choose which reports they may run, and any limits such as a period.\n4. Save. Copy access from another user fills it in from someone similar.' },
            guideButton,
        ],
    },

    settings: {
        version: 2,
        steps: [
            { title: 'Settings', body: 'Settings holds what the rest of the workspace depends on: people and access, the business set-up, and the workspace itself. You see the sections your access allows.' },
            ...inSection('Team Access', [
                { target: button('Team Access'), title: 'Team Access', body: 'Everyone who can sign in, with what they may open and do.' },
                { target: button('Add Profile'), title: 'Give someone a login', body: '1. Press Add Profile.\n2. Sign-in details: pick the employee, set an access password, the access level and the page they open on.\n3. Access: turn on login access and the other switches they need.\n4. Permissions: tick the modules they may open, the places they may sell at, delivery control and the other actions listed.\n5. Save. They can sign in straight away.' },
                { title: 'Change what someone may do', body: 'Open a person in the list to change their permissions, turn Epsilon on for them, or stop them signing in. Every change is kept in Change history.' },
            ]),
            ...inSection('Approval Rules', [
                { target: heading('Approval Rules'), rev: 6, title: 'Approval Rules', body: 'Who approves what, per module: sales, accommodation, purchase, expenses, attendance, inventory and assets, folio line corrections where the workspace has Folios, Sales prices below the floor where it has Price lists, refunds on returns where it has Returns, loyalty and vouchers, room rate changes where it has Hotel front office, and wet stock variances where it has Forecourt.' },
                { title: 'Set up approvals for a module', body: '1. Press the module.\n2. Add the approvers and give each a rank.\n3. Set the final rank: a record is fully approved once someone at that rank signs it.\n4. Choose which sections each approver covers, then save.' },
            ]),
            ...inSection('Two-step sign-in', [
                { target: heading('By role'), title: 'Two-step by role', body: 'Choose for owners, admins and staff whether a code from an authenticator app is asked for at sign-in.' },
                { target: heading('By person'), rev: 2, title: 'Two-step by person', body: 'Each person\u2019s setting, whether their authenticator is set up, and why they are or are not asked for a code. Use the filters to find people who still need to set it up. Change the setting next to a person to ask or stop asking them; turning it off asks you to confirm first.' },
            ]),
            ...inSection('Change history', [
                { target: tab('Settings'), title: 'Change history', body: 'Every change to settings, with who made it and what changed. Sign-in and access lists permission changes, sign-ins refused and from where.' },
            ]),
            ...inSection('General Config', [
                { target: heading('General Config'), title: 'General Config', body: 'The lists every module picks from. Each tab works the same way: press Create New to add, or press an entry to change it.' },
                ...inTab('Warehouses', [{ target: tab('Warehouses'), title: 'Warehouses and sales points', body: 'Your places. For each, choose whether it sells, receives purchases, which categories it holds and which payment methods it takes.' }]),
                ...inTab('Payment Methods', [{ target: tab('Payment Methods'), title: 'Payment methods', body: 'Cash, bank transfer, card and so on, with the account number and the modules each is used in.' }]),
                ...inTab('Product UOM', [{ target: tab('Product UOM'), title: 'Units of measure', body: 'Units such as pieces or crates. A unit can be a multiple of a base unit, such as a crate of 24 pieces.' }]),
                ...inTab('Product Categories', [{ target: tab('Product Categories'), title: 'Product categories', body: 'Groups such as Food or Drinks, used for places, reports and purchase and expense accounts.' }]),
                ...inTab('POS Settings', [{ target: tab('POS Settings'), rev: 2, title: 'POS settings', body: 'How the tills run, with the status and session manager. Restaurant mode is offered where you serve food.' }]),
                ...inTab('Operational G/L Linking', [{ target: tab('Operational G/L Linking'), title: 'Operational G/L linking', body: 'The record that ties modules to accounts. Create it once; Accounting Links fills it in.' }]),
                ...inTab('POS Reconciliation', [{ target: tab('POS Reconciliation'), title: 'POS reconciliation', body: 'Require a stock count before a session can end, and choose the places it applies to. Save Configuration.' }]),
                ...inTab('Backlog Access', [{ target: tab('Backlog Access'), title: 'Backlog access', body: 'How many hours someone given backlog access may post into past dates.' }]),
                ...inTab('Offline Sync', [{ target: tab('Offline Sync'), title: 'Offline sync password', body: 'The password the desktop app asks for before it syncs sales taken offline. Type it twice and press Set the password.' }]),
            ]),
            ...inSection('Accounting Links', [
                { target: heading('Accounting Links'), title: 'Accounting Links', body: 'Which account each module posts to. A module will not post until its links are set.' },
                { target: heading('Orders'), title: 'Fill in each group', body: 'Go down the page: orders, inventory and costing, purchases, vendors, expenses, sales and recovery, corporate sales, shortages, accommodation, rentals, payroll and assets. Pick a posting account for each line.' },
                { target: heading('Shortages'), title: 'Shortages', body: 'Where shortages are posted while staff debt is off. Set the default account, then press Add an account for each other one people may pick at the till or on a stock count.' },
                { target: heading('Payment Methods G/L Links'), title: 'Per payment method and place', body: 'Each payment method, sales point, purchase and expense category, room and rental space can post to its own account.' },
                { target: heading('Revenue by Product Category'), title: 'Income accounts of your own', body: 'Send a category to any income account, including one you added to the Chart of Accounts. Left on Usual account, it posts where its module always does.' },
                { target: heading('Revenue by Product or Service'), title: 'One product, one account', body: 'Press Add a product for a product, service or room that needs its own income account. It comes before the category and the sales point. Sales already posted stay where they are.' },
                { target: button('Save Links'), title: 'Save', body: 'Save Links keeps them. Refresh Links reads them again if someone else changed them.' },
                { target: button('Find next not linked'), title: 'Find what is missing', body: 'In a long group, press Find next not linked to jump to the next item that still has no account.' },
            ]),
            ...inSection('VAT', [
                { target: { text: 'Receive goods first, and record the invoice after', within: '.mainview' }, title: 'Buy in two steps', body: '1. Open Settings, Purchases and switch this on.\n2. Choose the account for goods received and not invoiced, or leave it to be added.\n3. Save. Then give Receive goods and Record purchase invoices to the right people under Team Access.' },
                { target: { text: 'Buy assets through orders', within: '.mainview' }, title: 'Buy assets through orders', body: 'Switch this on to have assets asked for, approved, ordered, received and invoiced in steps. Give the permissions for each step under Team Access, Assets.' },
                { target: heading('Charge VAT'), title: 'Turn VAT on', body: '1. Switch on Charge VAT.\n2. Set the day it starts and enter your tax ID.\n3. Check the rates and accounts.\n4. Press Save and turn VAT on. What is already posted stays as it is.' },
                { target: heading('Set VAT on many at once'), title: 'Set VAT on many at once', body: 'Press Set up everything for me to give every expense account, product, customer and vendor without a VAT choice the usual one under the Act. Or press Set them up for me beside one list to look through it before saving.' },
                { target: button('Open the list'), data: true, title: 'Change one or many', body: 'Press Open the list to search it, set all those shown to one answer, or change one. The same choice shows on the account, product, customer or vendor itself, and changing it there changes it here.' },
                { target: heading('Sales with no product'), title: 'Sales with no product', body: 'The VAT on rooms, rentals, folio charges and other income that has no product to say it. Use the usual answers puts back what the Act says.' },
                { target: heading('Purchases and VAT claimed back'), title: 'Claim back VAT paid', body: 'Whether VAT on purchases is claimed back, and the share you may claim if part of what you sell is exempt. The two lists are for expense accounts that have no choice.' },
            ]),
            ...inSection('Payroll Labels', [
                { target: heading('Column Management'), title: 'Payroll labels', body: 'Extra columns for the basic payroll sheet, such as a bonus. Type the name and press Add Column.' },
            ]),
            ...inSection('Stock control', [
                { target: heading('Stock control'), title: 'Stock control', body: 'Expiry tracking, first expiring first out, the expiry warning, a daily stock alert email and, where you serve food, the public menu address. Save the settings when done.' },
            ]),
            ...inSection('Receipts', [
                { target: tab('Payment receipt'), rev: 2, title: 'Receipts and slips', body: 'Design each slip separately and pick it with the tabs: the payment receipt, the customer bill and, where you serve food, the kitchen and bar slips.' },
                { target: heading('What prints'), title: 'What prints', body: 'Tick what appears: logo, company details, order number, who served, payments, a tax line and so on. Set the title and the texts above and below it.' },
                { target: heading('Printing'), rev: 2, title: 'Printing', body: 'Paper width, text size and copies. The preview shows the result as you change it, but the tills keep printing the last saved design until you press Save receipt designs. Not saved yet shows while there are changes.' },
            ]),
            ...inSection('Customer credit', [
                { target: heading('Customer funds check'), title: 'Customer funds check', body: 'Turn this on to refuse a sales order, shipment or invoice a corporate customer has not paid enough for, unless their approved credit limit covers the shortfall. Off until an admin turns it on. Credit limits themselves are asked for and approved under Customers & Vendors, Credit limits.' },
            ]),
            ...inSection('Staff debt', [
                { target: heading('Charge shortages to staff'), title: 'Charge shortages to staff, or not', body: 'On, a till or a stock count that comes up short becomes a debt of the person responsible. Off, it goes to an account instead: debts, recoveries and staff debt figures leave the workspace. What staff owe now is shown before it is switched off.' },
                { target: heading('Who picks the account when a session is short'), title: 'Who picks the account', body: 'Anyone ending a session, or only admins and the Session Manager. Others then see just the default account the shortage goes to. A session ended short always needs a note saying why.' },
                { target: heading('Accounts a shortage can go to'), title: 'The accounts', body: 'Press Change accounts to list them under Accounting Links, Shortages.' },
            ]),
            ...inSection('Company Profile', [
                { target: heading('Company details'), title: 'Company profile', body: 'Name, contact details, logo and the signature used on documents and PDFs. Press Save Company Profile.' },
                { target: heading('Industry'), rev: 4, title: 'Industry', body: 'What the business does. It decides which modules are suggested, which figures the dashboard adds, which parts of Settings show and which fields each module asks for, and can add starter product categories you do not have yet. It also puts that industry\'s modules first in the side menu and on the dashboard, picks the first page for people with no default module of their own, and may rename a module, such as Folios to Student accounts for a school. Nothing you already have is turned off or removed. Pick one and press Save industry.' },
                { target: heading('Report Addresses'), title: 'Report addresses', body: 'Email addresses that receive reports. Add Address, then Save Report Addresses.' },
            ]),
            { target: '.settings-setup', open: ['.settings-menu [data-view=industry]'], section: 'Industry set-up', title: 'Set up your modules', body: 'What each of your modules needs before staff start using it. Press Open to go to that module\u2019s own settings.' },
            ...inSection('Billing & Plan', [
                { target: heading('Renew subscription'), title: 'Renew', body: 'Pick the billing period and pay by card with Paystack, or by bank transfer with an invoice.' },
                { target: button("I've paid, verify now"), title: 'Paid by bank transfer', body: 'After the transfer to the account shown, press I\u2019ve paid, verify now. The plan renews once the payment is confirmed.' },
                { target: heading('Add modules'), rev: 2, title: 'Add modules', body: 'Your industry\u2019s modules come first, then those for any business, then those made for particular industries. You can add any of them.\nTick the ones you want and press Add Selected Modules. Some modules need others, which the list shows.' },
                ...inTab('Epsilon AI', [
                    { target: heading('Buy Epsilon AI seats'), title: 'Epsilon seats', body: 'Buy seats for Epsilon, the AI assistant, then turn it on for people in Team Access.' },
                    { target: heading("Epsilon's tone"), title: 'Tone and voice', body: 'Choose how Epsilon writes and the voice it reads answers in.' },
                ]),
            ]),
            guideButton,
        ],
    },
    // The Epsilon chat panel. It opens over any screen, so GuideContext.js
    // makes this the screen's tour while the panel is open. The past chats
    // steps only show in the full-screen view, and are offered as new the
    // first time someone opens it.
    epsilon: {
        version: 1,
        steps: [
            {
                onlyIf: '.epsilon-root [data-tour="composer"]',
                title: 'Meet Epsilon',
                body: 'Epsilon answers questions about this app and your records. It only uses what your own permissions let you see, so two people can get different answers to the same question.',
            },
            { target: '.epsilon-root [data-tour="composer"]', title: 'Ask a question', body: 'Type a question and press Enter to send it. Shift and Enter starts a new line. If Epsilon is still answering, what you send waits and goes as soon as the answer ends. Press the pencil on it to edit it first, or the cross to remove it.' },
            { target: '.epsilon-root .epsilon-starter', title: 'Not sure what to ask?', body: 'An empty chat offers a few questions to start with. Pressing one puts it in the box so you can change it before sending.' },
            {
                target: '.epsilon-root [data-tour="composer"]',
                onlyIf: { text: 'BC dashboard', within: 'nav.nav-list', kind: 'a, button' },
                rev: 2,
                title: 'Ask about Business Central',
                body: 'Ask Epsilon about any Business Central page, dashboard tile, report or column, and about your own figures: what the dashboard shows for a period or branch, a report run for you, the entries behind a figure, a financial analysis with margins, working capital and cash, the months of a year against the year before, what a change in prices or costs would do, reconciliations, accountability, sync and e-invoicing.\nIt reads only what your Business Central access lets you open. Every figure comes from your data, and projections are marked as estimates. Budgets are not read from Business Central yet.',
            },
            { target: '.epsilon-root [data-tour="voice"]', title: 'Talk instead of typing', body: 'Press the microphone to talk to Epsilon. It listens, answers out loud, then listens again. Tap the circle to interrupt it, and press Leave voice mode when you are done.' },
            { target: '.epsilon-root [data-tour="read-aloud"]', title: 'Read replies aloud', body: 'Turn this on to hear every reply while you keep typing. Press it again to stop.' },
            { target: '.epsilon-root .epsilon-usage-footer', data: true, title: 'What each answer used', body: 'Under every reply: the tokens it used and what that cost, how many are left in your current window, and when the window resets. Simple questions use none.' },
            { target: '.epsilon-root [data-tour="proposal"]', data: true, title: 'Proposals wait for you', body: 'When Epsilon suggests a purchase order or a correction, nothing happens until you press the button on the card. Check and change the lines first. Discard removes the card.' },
            { target: '.epsilon-root [data-tour="report"]', data: true, title: 'Reports', body: 'A report Epsilon builds shows here page by page. Export as PDF or Excel for the whole of it.' },
            { target: '.epsilon-root [data-tour="reload"]', title: 'Reload this chat', body: 'Reads this chat again from the server, for when you have used Epsilon on another device.' },
            { target: '.epsilon-root [data-tour="options"]', title: 'Chat options', body: 'Start a new chat, see past chats, choose how long answers are, or switch between light and dark.' },
            { target: '.epsilon-root [data-tour="full-screen"]', title: 'Full screen', body: 'Opens Epsilon full screen with your past chats beside it. Press it again to go back to the small panel.' },
            { target: '.epsilon-root [data-tour="new-chat"]', title: 'Start a new chat', body: 'Starts a fresh chat. The one you were in stays under Past chats.' },
            { target: '.epsilon-root [data-tour="past-chats"]', title: 'Past chats', body: 'Your earlier chats, newest first. Press one to open it, or the bin beside it to delete it. Use the arrows below the list for older chats.' },
            { target: '.epsilon-root [data-tour="style"]', title: 'How Epsilon answers', body: 'Quick gives short answers, Balanced is the usual, and Detailed explains more.' },
            { target: '.epsilon-root [data-tour="theme"]', title: 'Light or dark', body: 'Switches the chat between light and dark. Your choice is kept on this device.' },
            guideButton,
        ],
    },
}

export { tab, button, heading, field }
