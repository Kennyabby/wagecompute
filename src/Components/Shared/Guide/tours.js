// The step-by-step tours, one per module.
//
// A step points at a part of the screen in one of two ways:
// - a CSS selector string, for parts with a stable class or attribute;
// - { text, within, kind }: the first visible control whose label starts with
//   `text`, so a tour follows the words the person actually sees, and keeps
//   working when the layout around them changes.
// A step whose part is not on screen (hidden by permissions, an empty list)
// is left out of that run. A step with no target is shown in the middle.
//
// Raise a tour's `version` when it changes enough to be worth seeing again:
// everyone who finished or skipped an older version is offered it once more.
// The server only accepts the area keys listed in setupGuide.js (AREAS).

export const AREA_NAMES = {
    dashboard: 'Dashboard', journals: 'Journals & Chart of Accounts', employees: 'Employees',
    departments: 'Departments', positions: 'Positions', attendance: 'Attendance', payroll: 'Payroll',
    hrm: 'HRM', inventory: 'Inventory', assets: 'Assets', sales: 'Sales',
    'business-partners': 'Customers & Vendors', pos: 'Point of Sale', delivery: 'Order Delivery',
    accommodations: 'Accommodation', purchase: 'Purchases', expenses: 'Expenses',
    'business-central': 'Business Central', settings: 'Settings', setup: 'Getting set up',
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
    return [...scope.querySelectorAll(kinds)].find((el) => visible(el) && words(el).startsWith(want)) || null
}

// Short helpers so each tour reads as the screen does.
const tab = (text, within = '.mainview') => ({ text, within, kind: '[role=tab], .ux-tabs button' })
const button = (text, within = '.mainview') => ({ text, within, kind: 'button, a' })
const heading = (text, within = '.mainview') => ({ text, within, kind: 'h1, h2, h3' })
const field = (text, within = '.mainview') => ({ text, within, kind: 'label' })

// The side menu's Guide button. Every tour ends on it so people know where
// to find the tour again after skipping it.
const guideButton = {
    target: { text: 'Guide', within: '.nav-foot', kind: 'button' },
    title: 'Come back to this any time',
    body: 'Press Guide to take this tour again, see what is left to set up, or ask the setup helper a question about this screen.',
}

// Lists that most record modules share: dates, filters, export.
const filterSteps = [
    {
        target: field('From'),
        title: 'Pick the dates',
        body: 'From and To set the period the list and totals cover. Press Apply filters after changing them.',
    },
    {
        target: button('Filters'),
        title: 'Narrow the list',
        body: 'Filters opens more ways to narrow the list, such as location, status or who recorded it.',
    },
    {
        target: button('Export'),
        title: 'Take it to Excel',
        body: 'Export saves what is on screen as a spreadsheet, using the dates and filters you chose.',
    },
]

export const TOURS = {
    dashboard: {
        version: 1,
        steps: [
            {
                title: 'Welcome to your dashboard',
                body: 'This screen brings together sales, stock, purchases and expenses for the dates you pick.\nUse Next and Back to move through the tour, or Skip tour to close it. You can take it again from Guide in the side menu.',
            },
            {
                target: 'nav.nav-list',
                title: 'Your modules',
                body: 'Each module your workspace uses is listed here. Your access decides which ones you see and what you can do inside them.',
            },
            {
                target: button('Today'),
                title: 'Choose the period',
                body: 'Pick a ready range such as Today or This month, or type your own dates under From and To and press Apply dates.',
            },
            {
                target: field('Location'),
                title: 'Filter by place, product or person',
                body: 'Narrow every figure to one location, product, employee or season. Clear all filters puts everything back.',
            },
            {
                target: heading('Financial overview'),
                title: 'Financial overview',
                body: 'Revenue, cost of goods sold, stock adjustments and expenses for the period. Press a figure to see the records behind it, and use Excel or PDF to keep a copy.',
            },
            {
                target: heading('Needs your attention'),
                title: 'Needs your attention',
                body: 'Things waiting on someone show here so they do not get missed.',
            },
            {
                target: heading('Stock alerts'),
                title: 'Stock alerts',
                body: 'Items below their reorder level. Generate PO for inspection has Epsilon draft a purchase order for these items, which you check before anything is saved.',
            },
            {
                target: button('Payment receipts'),
                title: 'Payment receipts',
                body: 'Lists money by the day it was received. Search by order number or session ID to find a payment.',
            },
            guideButton,
        ],
    },

    journals: {
        version: 1,
        steps: [
            {
                title: 'Journals and chart of accounts',
                body: 'This is the accounting ledger. Sales, purchases, payroll and the other modules post here through the account links, and you can post your own journal entries.',
            },
            {
                target: tab('Chart of accounts'),
                title: 'Chart of accounts',
                body: 'Every account sits in a section: Assets, Liabilities, Equity, Revenue, Expenses or Cost of Goods Sold. A new workspace starts by setting up the default accounts.',
            },
            {
                target: button('Set up the default accounts'),
                title: 'Start with the default accounts',
                body: 'This adds a standard chart of accounts you can rename and extend. Only admins can do this.',
            },
            {
                target: button('New account'),
                title: 'Add an account',
                body: 'Add an account when the defaults do not cover something, for example a second bank account. Each account needs a section, a name and a code.',
            },
            {
                target: button('Account links'),
                title: 'Account links',
                body: 'Account links tell each module which accounts to post to, for example which revenue account a sale goes to. Modules stay on the setup screen until their links are filled in.',
            },
            {
                target: button('Add missing default accounts'),
                title: 'Fill the gaps',
                body: 'Adds any default account your chart is missing, without changing the ones you already have.',
            },
            {
                target: tab('General ledger and journals'),
                title: 'General ledger and journals',
                body: 'Every posted entry, by account and date. Post a manual journal here, or reverse an entry that was wrong. Entries are reversed so the history stays complete.',
            },
            {
                target: tab('Reports'),
                title: 'Reports',
                body: 'Trial balance, profit and loss and the other ledger reports, built from the posted entries.',
            },
            {
                target: heading('Month-end closing'),
                title: 'Month-end closing',
                body: 'Show the tools opens the month-end actions. Build monthly closings saves the balances for each month once it is done.',
            },
            guideButton,
        ],
    },

    employees: {
        version: 1,
        steps: [
            {
                title: 'Employees',
                body: 'Everyone on your staff list, with their department, position and contact details. Payroll and attendance read from this list.',
            },
            {
                target: button('Add Employee'),
                title: 'Add someone',
                body: 'Add one person at a time here. Set up departments and positions first so you can choose them on the form.',
            },
            {
                target: button('Import'),
                title: 'Add many at once',
                body: 'Import reads an Excel file with one person per row. There is a template to fill in.',
            },
            {
                target: tab('Current'),
                title: 'Current and dismissed',
                body: 'People who have left move to Dismissed, so their history and past payslips stay on record.',
            },
            {
                target: button('More filters'),
                title: 'Find people',
                body: 'Narrow the list by department, position or hire date, then press Apply filters.',
            },
            guideButton,
        ],
    },

    departments: {
        version: 1,
        steps: [
            {
                title: 'Departments',
                body: 'Departments group your staff, for example Kitchen, Bar or Front desk. Payroll and reports can be split by department.',
            },
            {
                target: button('Add Department'),
                title: 'Add a department',
                body: 'Give it a name and a short description.',
            },
            {
                target: tab('With people'),
                title: 'Who works where',
                body: 'With people lists departments that have staff now. No one now shows the empty ones.',
            },
            {
                target: button('Import'),
                title: 'Import and export',
                body: 'Import adds many departments from Excel. Export saves the list.',
            },
            guideButton,
        ],
    },

    positions: {
        version: 1,
        steps: [
            {
                title: 'Positions',
                body: 'Positions are job titles such as Cook or Accountant. Each employee holds one.',
            },
            {
                target: button('Add Position'),
                title: 'Add a position',
                body: 'Name the position. Each employee is given one on their form.',
            },
            {
                target: tab('With people'),
                title: 'Filled and empty positions',
                body: 'With people shows positions someone holds now. No one now shows positions that are empty.',
            },
            {
                target: button('Import'),
                title: 'Import and export',
                body: 'Import adds many positions from Excel. Export saves the list.',
            },
            guideButton,
        ],
    },

    attendance: {
        version: 1,
        steps: [
            {
                title: 'Attendance',
                body: 'Attendance records the days each person worked in a month. Payroll uses these days to work out pay.',
            },
            {
                target: button('Post attendance'),
                title: 'Post a month',
                body: 'Choose the file from your clock, or fill in the template by hand. Each month is posted once, and may need approval before payroll can use it.',
            },
            {
                target: tab('Posted'),
                title: 'Posted and waiting',
                body: 'Posted months are ready for payroll. Waiting for approval, Approved and Rejected show postings that are still being checked.',
            },
            {
                target: button('More filters'),
                title: 'Find a month',
                body: 'Narrow the list by month, department or people with no pay.',
            },
            {
                target: button('Export'),
                title: 'Export',
                body: 'Saves the postings on screen as a spreadsheet. Open a month and press Export to get each person in it.',
            },
            guideButton,
        ],
    },

    payroll: {
        version: 1,
        steps: [
            {
                title: 'Payroll',
                body: 'Payroll turns posted attendance into pay slips for each month.',
            },
            {
                target: button('Open Attendance'),
                title: 'Attendance comes first',
                body: 'A month needs its attendance posted before you can pay it.',
            },
            {
                target: tab('Pay slips'),
                title: 'Pay slips',
                body: 'Every saved pay slip, by person and month. Open one to print it or save it as a PDF.',
            },
            {
                target: tab('Months'),
                title: 'Months',
                body: 'Each paid month with its totals, ready to check against what was posted to the ledger.',
            },
            {
                target: button('Print or export'),
                title: 'Print or export',
                body: 'Print or export what is on screen.',
            },
            guideButton,
        ],
    },

    hrm: {
        version: 1,
        steps: [
            {
                title: 'HRM',
                body: 'HRM covers your staff from hiring to payroll: employee files, attendance, leave, payroll, loans and appraisals. Each part has its own page in the side menu.',
            },
            {
                target: 'nav.nav-list',
                title: 'The HRM pages',
                body: 'Employees, HR lists, Attendance, Leave, Payroll and the other HRM pages are listed in the side menu. What you see depends on your HR access.',
            },
            {
                target: button('Staff'),
                title: 'Quick links',
                body: 'Jump straight to staff, attendance, leave, payroll or loans owed.',
            },
            {
                target: heading('Net pay by month'),
                title: 'Net pay by month',
                body: 'The total paid each month. Show as a table gives the same figures as numbers.',
            },
            {
                target: heading('Away today'),
                title: 'Away today',
                body: 'People on leave or off today, so you can plan the day.',
            },
            {
                target: heading('Recent activity'),
                title: 'Recent activity',
                body: 'The latest HR changes. The Audit log lists every change with who made it.',
            },
            {
                title: 'Setting up HRM',
                body: 'Start in HR lists: departments, positions, work locations, levels, banks, document types, leave types and public holidays. Then add employees, post attendance and run payroll.',
            },
            guideButton,
        ],
    },

    inventory: {
        version: 1,
        steps: [
            {
                title: 'Inventory',
                body: 'Inventory tracks every product in every place: what came in, what went out, and what is left.',
            },
            {
                target: tab('Units and settings'),
                title: 'Start with units and settings',
                body: 'Set up units of measure, such as pieces or crates, and product categories before adding products.',
            },
            {
                target: tab('Products'),
                title: 'Products',
                body: 'Add products here with their unit, category, cost and price.',
            },
            {
                target: tab('Stock'),
                title: 'Stock',
                body: 'How much of each product is in each place right now.',
            },
            {
                target: tab('Movements'),
                title: 'Movements',
                body: 'Every change to stock, with the record that caused it: a sale, a purchase, a transfer or an adjustment.',
            },
            {
                target: tab('Adjustments'),
                title: 'Adjustments and transfers',
                body: 'Adjustments correct stock for damage or loss. Transfer orders move stock between places.',
            },
            {
                target: tab('Reconciliation'),
                title: 'Count your stock',
                body: 'Count what is on the shelf and compare it with what the system expects. Posting a count adjusts the difference.',
            },
            {
                target: button('Opening stock'),
                title: 'The period at a glance',
                body: 'Opening stock, purchases, sales, transfers and adjustments add up to closing stock. Press a figure to see its records.',
            },
            {
                target: heading('Running low'),
                title: 'Running low and expiring',
                body: 'Products below their reorder level, and batches close to expiry when expiry tracking is turned on in Settings.',
            },
            guideButton,
        ],
    },

    assets: {
        version: 1,
        steps: [
            {
                title: 'Assets',
                body: 'The register of what your business owns, such as equipment and vehicles, with depreciation worked out each month.',
            },
            {
                target: button('New asset'),
                title: 'Add an asset',
                body: 'Record what it cost, when it was bought, how long it will last and what it will be worth at the end.',
            },
            {
                target: tab('Groups'),
                title: 'Groups',
                body: 'Groups set the depreciation method, useful life and residual value for a type of asset. Set them up first so each new asset picks them up.',
            },
            {
                target: button('Run depreciation'),
                title: 'Run depreciation',
                body: 'Posts every month that is due, for every asset in use. Months already posted are skipped, so running it twice posts nothing new.',
            },
            {
                target: tab('Disposals'),
                title: 'Disposals',
                body: 'Selling or writing off an asset is recorded here, and the gain or loss is posted.',
            },
            {
                target: tab('Requests'),
                title: 'Requests',
                body: 'Changes waiting for approval, if your approval rules ask for it.',
            },
            {
                target: button('Register as PDF'),
                title: 'Asset register',
                body: 'Print the full register with cost, depreciation so far and book value.',
            },
            guideButton,
        ],
    },

    sales: {
        version: 1,
        steps: [
            {
                title: 'Sales',
                body: 'Sales holds each day\'s takings, rentals, debts and invoices, and posts them to the ledger.',
            },
            {
                target: button('Post a sales day'),
                title: 'Post a sales day',
                body: 'Record a day\'s sales with how they were paid: cash, bank or debt.',
            },
            {
                target: tab('Sales days'),
                title: 'Sales days',
                body: 'Every sales day posted, with its totals and who posted it.',
            },
            {
                target: tab('Debt recovery'),
                title: 'Debt recovery',
                body: 'Money still owed from sales. Record payments here as they come in.',
            },
            {
                target: tab('Quotes, orders and invoices'),
                title: 'Quotes, orders and invoices',
                body: 'Quotes, orders and invoices for your customers.',
            },
            {
                target: button('Send offline sales'),
                title: 'Send offline sales',
                body: 'Sales saved on this device while the internet was down are sent when you press this.',
            },
            ...filterSteps,
            guideButton,
        ],
    },

    'business-partners': {
        version: 1,
        steps: [
            {
                title: 'Customers and vendors',
                body: 'The people and businesses you sell to and buy from, with what each one owes or is owed.',
            },
            {
                target: button('New customer'),
                title: 'Add a customer or vendor',
                body: 'Add a customer here. Switch to the Vendors tab to add a supplier.',
            },
            {
                target: tab('Sales documents'),
                title: 'Sales documents and bills',
                body: 'Invoices you sent customers and bills you received from vendors.',
            },
            {
                target: tab('Payments'),
                title: 'Payments',
                body: 'Money received from customers and paid to vendors, matched against their documents.',
            },
            {
                target: tab('Reports'),
                title: 'Reports',
                body: 'Aged receivables and payables, and a ledger for each customer and vendor.',
            },
            ...filterSteps,
            guideButton,
        ],
    },

    pos: {
        version: 1,
        steps: [
            {
                title: 'Point of Sale',
                body: 'Take orders at the counter, collect payment and close each session at the end of a shift.',
            },
            {
                target: '.mainview [role=tablist]',
                title: 'Pick your location',
                body: 'Each location has its own tills. Choose where you are working.',
            },
            {
                target: heading('Tills'),
                title: 'Tills',
                body: 'Press a free till to start a session and take orders. A till in use by someone else is marked.',
            },
            {
                target: button('All sessions'),
                title: 'All sessions',
                body: 'Every open and closed session, for supervisors who need to check or close them.',
            },
            {
                target: button('Sync now'),
                title: 'Working offline',
                body: 'If the connection drops, sales are kept on this device. Press Sync now once the network is back.',
            },
            guideButton,
        ],
    },

    delivery: {
        version: 1,
        steps: [
            {
                title: 'Order delivery',
                body: 'Serve orders to tables, and see what is still waiting to be delivered.',
            },
            {
                target: '.mainview [role=tablist]',
                title: 'Pick your location',
                body: 'Choose where you are working. Each location has its own tables.',
            },
            {
                target: heading('Tables'),
                title: 'Tables',
                body: 'Press a table to see its orders. The label shows whether it is free or has something to deliver.',
            },
            {
                target: button('All sessions'),
                title: 'All sessions',
                body: 'Every open and closed session, for supervisors.',
            },
            {
                target: button('Sync now'),
                title: 'Working offline',
                body: 'Deliveries made without a connection are kept on this device. Press Sync now once the network is back.',
            },
            guideButton,
        ],
    },

    accommodations: {
        version: 1,
        steps: [
            {
                title: 'Accommodation',
                body: 'Bookings, rooms and guests in one place.',
            },
            {
                target: tab('Rooms'),
                title: 'Set up your rooms',
                body: 'Rooms are products in the Room category. Add them in Inventory under Products with a sales price, and they show here.',
            },
            {
                target: button('Book a room'),
                title: 'Book a room',
                body: 'Choose the guest, the room and the dates of the stay.',
            },
            {
                target: tab('Guests'),
                title: 'Guests',
                body: 'Everyone who has stayed, with their past bookings.',
            },
            {
                target: button('Rooms in use today'),
                title: 'Rooms in use today',
                body: 'How full you are today.',
            },
            ...filterSteps,
            guideButton,
        ],
    },

    purchase: {
        version: 1,
        steps: [
            {
                title: 'Purchases',
                body: 'Order from vendors, receive the goods into stock and record what you paid.',
            },
            {
                target: button('New purchase'),
                title: 'New purchase',
                body: 'Choose the vendor, the items and where they are going. Receiving a purchase adds the items to stock.',
            },
            {
                target: tab('Requests'),
                title: 'Requests',
                body: 'Purchases waiting for approval, if your approval rules ask for it.',
            },
            {
                target: field('Dates by'),
                title: 'Which date to use',
                body: 'Choose whether the dates match when a purchase was ordered, approved, received or last paid.',
            },
            ...filterSteps,
            guideButton,
        ],
    },

    expenses: {
        version: 1,
        steps: [
            {
                title: 'Expenses',
                body: 'Running costs that are not stock, such as rent, fuel or repairs.',
            },
            {
                target: button('New expense'),
                title: 'New expense',
                body: 'Record what was spent, what it was for, and how it was paid.',
            },
            {
                target: tab('Requests'),
                title: 'Requests',
                body: 'Expenses waiting for approval, if your approval rules ask for it.',
            },
            {
                target: field('Dates by'),
                title: 'Which date to use',
                body: 'Choose whether the dates match the expense date, when it was approved, or when it was recorded.',
            },
            ...filterSteps,
            guideButton,
        ],
    },

    'business-central': {
        version: 1,
        steps: [
            {
                title: 'Business Central',
                body: 'Connects this workspace to your Microsoft Dynamics Business Central server so its records can be read here.',
            },
            {
                target: heading('Business Central server'),
                title: 'The connection',
                body: 'Enter the OData address and the sign-in your Business Central administrator gave you.',
            },
            {
                target: button('Test connection'),
                title: 'Test it first',
                body: 'Checks the details and lists the companies you can reach.',
            },
            {
                target: heading('Company and data'),
                title: 'Company and data',
                body: 'Choose the company, how branches are held, and whether reports read live from Business Central or from a saved copy.',
            },
            {
                target: button('Save connection'),
                title: 'Save the connection',
                body: 'Saves the connection for this workspace.',
            },
            {
                target: heading('Move between workspaces'),
                title: 'Move between workspaces',
                body: 'A Business Central company belongs to one workspace at a time. Make a code here, and enter it in the workspace that should have it.',
            },
            guideButton,
        ],
    },

    settings: {
        version: 1,
        steps: [
            {
                title: 'Settings',
                body: 'Settings holds what the rest of the workspace depends on. Most of it is for admins.',
            },
            {
                target: button('Team Access'),
                title: 'Team Access',
                body: 'Add the people who use this workspace and choose what each one can see and do.',
            },
            {
                target: button('Approval Rules'),
                title: 'Approval Rules',
                body: 'Decide which records need someone to approve them before they are posted.',
            },
            {
                target: button('General Config'),
                title: 'General Config',
                body: 'Warehouses, payment methods, units of measure and product categories. Most modules need these first.',
            },
            {
                target: button('Accounting Links'),
                title: 'Accounting Links',
                body: 'Which ledger accounts each module posts to. Set up the chart of accounts in Journals before filling these in.',
            },
            {
                target: button('Stock control'),
                title: 'Stock control',
                body: 'Expiry tracking, first expiring first out and daily stock alerts. All are off until you turn them on.',
            },
            {
                target: button('Two-step sign-in'),
                title: 'Two-step sign-in',
                body: 'Ask for a code from an authenticator app as well as the password when people sign in.',
            },
            {
                target: button('Change history'),
                title: 'Change history',
                body: 'Every settings change, with who made it and when.',
            },
            {
                target: button('Company Profile'),
                title: 'Company Profile and billing',
                body: 'Your business details, logo and plan.',
            },
            guideButton,
        ],
    },
}

export { tab, button, heading, field }
