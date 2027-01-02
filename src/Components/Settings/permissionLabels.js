import { MODULE_PAGES } from '../Shared/modulePages'

// Readable names for the permission keys stored on a login. The key itself is
// still shown beside the name, because the help pages, Epsilon and support all
// refer to permissions by key.
const WORDS = {
    pos: 'POS',
    doc: 'document',
    postsales: 'sales posting',
    postaddsalesproduct: 'products added to a posted sales day',
    postrentals: 'rental posting',
    postrecovery: 'debt recovery posting',
    postaccommodation: 'accommodation posting',
    postpurchase: 'purchase posting',
    postexpense: 'expense posting',
    postpayment: 'payment posting',
    postattendance: 'attendance posting',
    postpayroll: 'payroll posting',
    posttransfer: 'transfer posting',
    postproduction: 'production posting',
    postdamage: 'damage and loss posting',
    postadjustment: 'stock count posting',
    postasset: 'asset booking',
    postdisposal: 'asset disposal',
    postdepreciation: 'depreciation posting',
    postcredit: 'customer credit limits',
    correctfolio: 'folio line corrections',
    pricing: 'sales prices below the floor',
    refund: 'refunds on returns',
    rateoverride: 'reservation rate changes',
    wetstock: 'wet stock variances',
    bill_mismatch: 'vendor invoices that do not match',
    budgets: 'budgets and requests to go over them',
    requisition: 'requisitions from sites',
    grant_spend: 'spending over a grant budget',
    discounts: 'school discounts and scholarships',
    accomodation: 'accommodation',
}

const NAMES = {
    allowBacklogs: 'Work on earlier days',
    postAttendance: 'Post attendance',
    postPayroll: 'Post payroll',
    manage_two_step: 'Manage two-step sign-in',
    enable_employee_debt_recovery: 'Turn on employee debt recovery',
    imports: 'Import data',
    adjustments: 'Stock adjustments',
    // Nobody posts these directly since 2026-12-20: the holder writes them
    // and sends them for approval (Approval Rules decides who approves).
    allow_production_posts: 'Write production orders',
    allow_transfer_posts: 'Write transfer orders',
    allow_asset_posts: 'Book and dispose of assets, sent for approval',
    allow_depreciation_posts: 'Post depreciation, sent for approval',
    reports: 'Reports',
    open_folio: 'Open, change and close folios',
    charge_folio: 'Put charges on a folio',
    settle_folio: 'Take payments on folios',
    transfer_folio: 'Move folio balances to another folio or a company',
    manage_price_lists: 'Create and change price lists and customer groups',
    manage_promotions: 'Create, change and end promotions',
    override_price: 'Sell below the list price, down to the floor',
    process_return: 'Make returns and refunds against till receipts',
    issue_voucher: 'Sell gift vouchers',
    manage_loyalty: 'Set the loyalty rules and change loyalty accounts',
    manage_reservations: 'Make, change and cancel reservations and take deposits',
    check_in_out: 'Check guests in and out and charge extras to their folio',
    run_night_audit: 'Run night audit and mark no-shows',
    manage_housekeeping: 'Set room states, give tasks, record lost property and charge the minibar',
    override_rate: 'Ask for a rate other than the plan on a reservation',
    kitchen_display: 'Use the kitchen display: start, finish and serve tickets',
    manage_recipes: 'Set recipes and kitchen stations, and see dish costs',
    manage_forecourt: 'Set up Forecourt: tanks, pumps, nozzles, fuel prices, fleet vehicles and corrected readings',
    record_meters: 'Open and close forecourt shifts with meter readings, record pump tests and ring up metered fuel',
    record_dips: 'Record tank dips and deliveries, and send wet stock for approval',
    post_credit_notes: 'Post credit notes that take money off an invoice, and take goods back into stock',
    receive_goods: 'Receive goods against a purchase order, when goods are invoiced after they come in',
    invoice_purchases: 'Record the vendor invoice for goods someone else received',
    receive_and_invoice: 'Do both steps: receive goods and record the invoice for the same goods',
    order_assets: 'Order approved assets from a vendor, and close an order',
    receive_assets: 'Receive assets against an order',
    invoice_assets: 'Record the vendor invoice for assets someone else received',
    receive_and_invoice_assets: 'Do both steps for assets: receive them and record their invoice',
    file_vat_returns: 'File monthly VAT returns and record what is paid to the tax office',
    post_landed_cost: 'Add freight, duty and clearing to the cost of goods received, and reverse it',
    match_vendor_invoice: 'Record vendor invoices against purchases, and reverse them',
    manage_billing_schedules: 'Set up billing schedules, reminders and monthly statements',
    run_billing: 'Bill customers from a schedule, and send statements and reminders',
    plan_runs: 'Plan delivery runs and record stops for any driver',
    drive_runs: 'Drive: see your own runs, record deliveries, proof and money collected',
    close_runs: 'Close delivery runs: receive goods that came back and count the cash',
    manage_cost_lines: 'Create, change and close cost lines, and split pay between them',
    manage_budgets: 'Write and revise budgets, and send them for approval',
    approve_budgets: 'Approve budgets and requests to go over them',
    assign_assets: 'Hand assets over, take them back and record meter readings',
    manage_maintenance: 'Set service plans, run work orders and record meter readings',
    manage_projects: 'Write projects, tasks, milestones and rate cards',
    log_time: 'Log your own hours on projects you are on',
    approve_time: 'Approve hours on projects you manage',
    bill_projects: 'Invoice clients for projects, and see what projects earn',
    see_all_projects: 'See every project and site, also those you are not on',
    manage_sites: 'Write sites and bills of quantities, subcontracts, certificates, and send crew to payroll',
    request_materials: 'Ask for materials for a site',
    record_site: 'Send and record materials, crew, plant and the diary on a site',
    approve_requisition: 'Approve requisitions from sites',
    manage_grants: 'Write grants, record money received and choose restricted accounts',
    run_distributions: 'Register beneficiaries and record distributions',
    approve_grant_spend: 'Approve spending over a grant budget',
    manage_fleet: 'Set up vehicles, drivers, routes and rates, and clear what a driver owes',
    run_trips: 'Plan and run trips, and give and settle drivers’ cash',
    log_fuel: 'Log fuel',
    bill_trips: 'Invoice trips, and see what trips earn',
    manage_farm: 'Set up fields and cycles, take back harvests and hours, and close cycles',
    record_farm: 'Record inputs, hours, harvests and the livestock register',
    manage_boms: 'Write bills of materials, work centres and rates, and see costs',
    run_work_orders: 'Plan and run work orders: issue materials, record hours, receive output',
    pass_quality: 'Pass or fail output that waits for its quality check',
    plan_materials: 'Plan materials, and see what products cost to make',
    manage_students: 'Register students and guardians, set up terms and classes, and promote',
    manage_fees: 'Set school fees, bill classes, take payments and ask for discounts',
    record_grades: 'Mark attendance and enter marks for the classes and subjects you teach',
    approve_discounts: 'Approve school discounts and scholarships',
    register_patients: 'Register patients, book appointments, check patients in and take payments',
    clinical_notes: 'Open clinical records, and write vital signs, notes and diagnoses',
    prescribe: 'Open clinical records and prescribe',
    dispense: 'Open prescriptions and dispense them from stock',
    lab_results: 'Open test requests and enter results',
    admit_discharge: 'Admit, move and discharge patients',
    manage_claims: 'Bill visits, keep schemes, and make and follow claims',
    manage_clinic: 'Set up services, beds and clinic settings, take back charges, and review who opened records',
    sell_controlled: 'Sell controlled products at the till, with the prescription',
    manage_controlled: 'Mark controlled products and set register classes',
}

// Set for a sales point by name: pos_bar1, delivery_bar1, override_bar1.
const BY_LOCATION = { pos: 'Sell at', delivery: 'Deliver for', override: 'Override at' }

export const permissionLabel = (key, locations = []) => {
    const text = String(key || '')
    if (NAMES[text]) return NAMES[text]
    const page = MODULE_PAGES.find((entry) => entry.key === text)
    if (page) return page.label
    const [, kind, place] = text.match(/^(pos|delivery|override)_(.+)$/) || []
    if (kind && locations.includes(place)) return `${BY_LOCATION[kind]} ${place}`
    const sentence = text.split('_').map((word) => WORDS[word.toLowerCase()] || word).join(' ')
    return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

/** True when the search text is in the key or in the name shown for it. */
export const permissionFits = (key, query, locations = []) => {
    const wanted = String(query || '').trim().toLowerCase()
    return !wanted || String(key).toLowerCase().includes(wanted) || permissionLabel(key, locations).toLowerCase().includes(wanted)
}
