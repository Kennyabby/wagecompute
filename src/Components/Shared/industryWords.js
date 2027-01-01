// What Settings and the dashboard say to each industry. A clinic is told to
// set up dispensaries and wards, a builder stores and sites. Words only: they
// change nothing a workspace can do, and one without an industry gets none.
// The keys are the server's (wageserver Billing/industryProfiles.js).
const WORDS = {
    retail: {
        roles: 'cashier, shop supervisor, store keeper, accountant and owner', approve: 'refunds, stock counts, sales prices below the floor and purchases',
        places: 'each shop, the back store and the warehouse', goods: 'Groceries, Household and Drinks', units: 'pieces, packs and cartons', pay: 'cash, card terminal and bank transfer',
        accounts: 'Orders, Returns, loyalty and vouchers, and Landed cost', extras: 'Sales bonus, Till shortage and Overtime',
        stock: 'Turn on expiry for food and drinks, so the oldest is sold first.', receipts: 'Put your return policy in the text below the receipt.', credit: 'Useful for offices and schools that buy on account.',
        top: 'Top products',
    },
    distribution: {
        roles: 'sales representative, depot keeper, driver, credit controller and owner', approve: 'credit limits, sales prices below the floor, transfers and purchases',
        places: 'each depot, and a van if it carries stock', goods: 'Trade goods, by the brand or line you carry', units: 'pieces and cartons, with the carton as a multiple of the piece', pay: 'bank transfer and cheque, with cash on delivery',
        accounts: 'Corporate Sales, Inventory and Costing, and Landed cost', extras: 'Sales commission, Trip allowance and Overtime',
        stock: 'Set reorder levels for the lines that sell fastest, and turn on the daily stock alert.', receipts: 'Drivers hand over the delivery note, so show the customer and the address.', credit: 'Most of your customers buy on account. Turn the check on and give each one a limit.',
        top: 'Top lines',
    },
    pharmacy: {
        roles: 'pharmacist, sales assistant, store keeper and owner', approve: 'refunds, stock counts, damage and purchases',
        places: 'the dispensary counter and the store', goods: 'Medicines, Controlled medicines and Personal care', units: 'tablets, packs and bottles', pay: 'cash, card terminal and bank transfer',
        accounts: 'Orders, Inventory and Costing, and Returns', extras: 'Professional allowance and Shift allowance',
        stock: 'Turn on expiry and a long warning, so a batch can go back to the supplier in time.', receipts: 'Put the pharmacist\u2019s name or licence number in the text below the receipt.', credit: 'Useful for clinics and companies that buy on account.',
        top: 'Top medicines and products',
    },
    fuel: {
        roles: 'pump attendant, shift supervisor, station manager and owner', approve: 'wet stock variances, refunds and purchases',
        places: 'the forecourt, the shop and the lube bay', goods: 'Fuel, Lubricants and Shop items', units: 'litres for fuel, pieces for the shop', pay: 'cash, card terminal, bank transfer and fleet account',
        accounts: 'Forecourt, Folios and Orders', extras: 'Shift allowance and Pump shortage',
        stock: 'Fuel is counted by dip on the Forecourt page. The settings here are for the shop.', receipts: 'Fleet customers ask for the plate number and litres on the receipt.', credit: 'Fleet customers buy on account. Give each one a limit.',
        top: 'Top fuels and products',
    },
    restaurants: {
        roles: 'waiter, cashier, cook, bar staff and manager', approve: 'refunds, damage and waste, and purchases',
        places: 'the dining room, the bar, the kitchen and the store', goods: 'Food, Drinks and Ingredients', units: 'plates and bottles to sell, kilograms and litres for ingredients', pay: 'cash, card terminal, bank transfer and house account',
        accounts: 'Orders, Folios, and Returns, loyalty and vouchers', extras: 'Service charge share, Meals and Overtime',
        stock: 'Turn on expiry for fresh ingredients. Recipes take them out of stock as dishes sell.', receipts: 'Set up the customer bill, the kitchen slip and the bar slip as well as the receipt.', credit: 'For regulars and companies that settle monthly.',
        top: 'Top dishes and drinks',
    },
    hospitality: {
        roles: 'receptionist, housekeeper, waiter, night auditor and manager', approve: 'rate overrides, corrections to folio lines and refunds',
        places: 'the front desk, the restaurant, the bar and the store', goods: 'Room, Food and Drinks. Rooms are found by the Room category', units: 'nights for rooms, plates and bottles for the outlets', pay: 'cash, card terminal, bank transfer and room account',
        accounts: 'Front office, Folios, Accommodation and Orders', extras: 'Service charge share, Night allowance and Meals',
        stock: 'Turn on expiry for kitchen and bar stock, and set reorder levels for room supplies.', receipts: 'Set up the guest bill first, then the kitchen and bar slips.', credit: 'For companies that house their staff with you and settle monthly.',
        top: 'Top food, drinks and extras',
    },
    'professional-services': {
        roles: 'consultant, project manager, finance officer and partner', approve: 'time entries, expenses and credit limits',
        places: 'your office, and a store only if you keep materials', goods: 'Consulting and Retainer', units: 'hours and days', pay: 'bank transfer and cheque',
        accounts: 'Projects and Corporate Sales', extras: 'Project bonus, Transport and Data allowance',
        stock: 'Only needed if you keep office supplies or resell items.', receipts: 'Clients get invoices. Set this up if you also take payment at the desk.', credit: 'Leave this off if you bill after the work is done.',
        top: 'Services and items sold',
    },
    education: {
        roles: 'class teacher, admissions officer, bursar and head of school', approve: 'fee discounts, budgets and expenses',
        places: 'the book and uniform store, and the kitchen if you board', goods: 'Tuition, Boarding, and Books and uniforms', units: 'terms for fees, pieces and sets for uniforms', pay: 'bank transfer, card terminal and cash at the bursary',
        accounts: 'School, Corporate Sales and Folios', extras: 'Extra lessons, Housing and Responsibility allowance',
        stock: 'Set reorder levels for uniforms and books before each term starts.', receipts: 'Guardians ask for the student\u2019s name and class on the receipt.', credit: 'School fees are billed before they are paid, so this check never blocks a fee bill.',
        top: 'Books, uniforms and items given out',
    },
    manufacturing: {
        roles: 'production planner, line operator, quality officer, store keeper and factory manager', approve: 'production orders, transfers, purchases and stock counts',
        places: 'the raw materials store, the shop floor, quality hold and finished goods', goods: 'Raw materials, Packaging and Finished goods', units: 'kilograms, metres and litres in, pieces and cartons out', pay: 'bank transfer and cheque',
        accounts: 'Inventory and Costing, with Production WIP and Production Variance, and Work orders', extras: 'Production bonus, Shift allowance and Overtime',
        stock: 'Reorder levels feed material planning, so set them for every raw material.', receipts: 'Customers collecting goods get a delivery note. Set up the receipt for factory shop sales.', credit: 'For distributors who take goods before paying.',
        top: 'Top finished goods',
    },
    construction: {
        roles: 'site engineer, foreman, quantity surveyor, store keeper and project director', approve: 'site requisitions, purchases, budgets and expenses',
        places: 'the main store and one store for each site', goods: 'Building materials and Consumables', units: 'bags, tonnes, lengths, square metres and trips', pay: 'bank transfer and cheque, with petty cash on site',
        accounts: 'Construction sites, Vendors and Assets', extras: 'Site allowance, Overtime and Hazard allowance',
        stock: 'Set a reorder level for cement and rods at each site store.', receipts: 'Clients are billed by certificate. Set this up only if you sell from the yard.', credit: 'Certificates are billed as work is approved. Use this for customers who buy materials.',
        top: 'Materials that moved most',
    },
    logistics: {
        roles: 'driver, dispatcher, workshop officer, billing officer and fleet manager', approve: 'expenses, asset requests and purchases',
        places: 'the depot, the workshop store and the fuel tank', goods: 'Haulage, Delivery and Spare parts', units: 'trips, tonnes and litres', pay: 'bank transfer, with cash advances to drivers',
        accounts: 'Fleet, Corporate Sales and Assets', extras: 'Trip bonus, Road allowance and Overtime',
        stock: 'Set reorder levels for tyres, filters and oil.', receipts: 'The receiver signs for the drop, so show the waybill number.', credit: 'Haulage customers settle monthly. Give each one a limit.',
        top: 'Parts and items that moved most',
    },
    agriculture: {
        roles: 'farm hand, farm supervisor, store keeper, sales officer and farm manager', approve: 'production, damage and loss, purchases and stock counts',
        places: 'the farm store, the produce shed and the feed store', goods: 'Inputs, Produce and Feed', units: 'kilograms, bags, crates and birds', pay: 'bank transfer and cash at the farm gate',
        accounts: 'Farm, Work orders and farm cycles, and Inventory and Costing', extras: 'Harvest bonus, Casual days and Housing',
        stock: 'Turn on expiry for feed, vaccines and chemicals.', receipts: 'For farm gate sales. Show the weight and the grade.', credit: 'For processors and markets that pay after they sell.',
        top: 'Top produce',
    },
    healthcare: {
        roles: 'receptionist, nurse, doctor, laboratory scientist, pharmacist and billing officer', approve: 'corrections to patient accounts, stock counts, damage and purchases',
        places: 'the pharmacy, the ward store and the laboratory store', goods: 'Consultation, Drugs and Consumables', units: 'tablets, vials, packs and tests', pay: 'cash, card terminal, bank transfer and scheme claims',
        accounts: 'Clinic, Folios, and Inventory and Costing', extras: 'Call duty, Hazard allowance and Shift allowance',
        stock: 'Turn on expiry and a long warning for drugs and reagents.', receipts: 'Keep what was treated off the receipt. Show the patient number and the amount.', credit: 'Scheme bills are raised before the scheme pays, so this check never blocks them.',
        top: 'Drugs and supplies that moved most',
    },
    nonprofit: {
        roles: 'field officer, programme manager, store keeper, finance officer and director', approve: 'grant spending, budgets, expenses and purchases',
        places: 'the programme store and each field office', goods: 'Programme supplies', units: 'pieces, packs and kits', pay: 'bank transfer and field cash',
        accounts: 'Grants, Vendors and Expenses', extras: 'Field allowance, Per diem and Stipend',
        stock: 'Turn on expiry for medicines and food parcels.', receipts: 'Donors get a grant receipt from the Grants page.', credit: 'Rarely needed. Leave it off unless you sell to customers.',
        top: 'Supplies that moved most',
    },
}

/** The words for a workspace, or null without an industry. */
export const wordsOf = (centralCompany) => WORDS[centralCompany?.industryGuide?.industry || ''] || null

// A pay column for shortages has no use where staff are not charged for them.
const withoutShortage = (extras) => {
    const kept = extras.split(/, | and /).filter((word) => !/shortage/i.test(word))
    return kept.length > 1 ? `${kept.slice(0, -1).join(', ')} and ${kept[kept.length - 1]}` : kept[0]
}

/** One line for a Settings section. `list` is the open General Config tab. */
export const settingsNote = (centralCompany, view, list = '', staffDebt = true) => {
    const w = wordsOf(centralCompany)
    if (!w) return ''
    switch (view) {
        case 'employees': return `The usual logins here: ${w.roles}. Give each one only the pages they work on.`
        case 'approvals': return `Usually approved by someone senior: ${w.approve}.`
        case 'accounting': return `Check these first, because most of your postings use them: ${w.accounts}.`
        case 'payroll': return `Columns often added: ${staffDebt ? w.extras : withoutShortage(w.extras)}.`
        case 'stock': return w.stock
        case 'receipts': return w.receipts
        case 'credit': return w.credit
        case 'general': return {
            warehouses: `Your places are likely to be ${w.places}.`, product_categories: `Group what you keep and sell, such as ${w.goods}.`,
            uom: `The units you will use most: ${w.units}.`, paymentMethods: `Money usually comes in by ${w.pay}.`,
        }[list] || ''
        default: return ''
    }
}

// Settings that sit on the module's own page: [module, what is set there].
const SETUP = [
    ['clinic', 'Services and prices, schemes, wards and beds, departments, the consent patients sign and how long records are kept.'],
    ['school', 'Sessions and terms, classes and subjects, fee schedules, discounts and the grades on report cards.'],
    ['front-office', 'Room types and rates, rate plans, check-in and check-out times, tax, service charge and cancellation fees.'],
    ['forecourt', 'Tanks, pumps and nozzles, pump prices and how much loss is allowed before approval.'],
    ['kitchen', 'Kitchen stations and the categories each one cooks, and the recipe of every dish.'],
    ['controlled', 'Which products are controlled, their class and what the seller must record.'],
    ['fleet', 'Vehicles and their papers, drivers and licences, routes and rates.'],
    ['farm', 'Fields and pens, cycle types, and the rates for labour and machines.'],
    ['sites', 'Sites with their priced bill, retention, crew and plant rates.'],
    ['projects', 'Rate cards, project settings and who works on each project.'],
    ['grants', 'Donors, tranches, reports due and the accounts spending is taken from.'],
    ['manufacturing', 'Bills of material, work centres and their rates, quality hold and the planning period.'],
    ['price-lists', 'Price lists, customer groups, promotions and the lowest price allowed.'],
    ['returns', 'Whether points are given, what a point is worth, and vouchers.'],
    ['folios', 'Credit limits and the places each account can be charged from.'],
    ['recurring-billing', 'Billing schedules, reminders and statements.'],
    ['delivery-runs', 'Drivers, vehicles and the proof asked for at each drop.'],
    ['landed-cost', 'How freight and duty are shared over goods, and how far a vendor invoice may differ.'],
    ['cost-lines', 'The departments, projects or products that costs are followed by.'],
    ['budgets', 'Budget periods, and whether going over warns or blocks.'],
    ['asset-care', 'Maintenance plans, and who holds each asset.'],
]
/** The industry's modules that have settings of their own, in menu order. */
export const setupOf = (centralCompany, enabledModules = []) => {
    if (!wordsOf(centralCompany)) return []
    const nav = centralCompany?.industryGuide?.layout?.nav || []
    const at = (key) => (nav.includes(key) ? nav.indexOf(key) : nav.length)
    return SETUP.filter(([key]) => enabledModules.includes(key)).sort((a, b) => at(a[0]) - at(b[0]))
}
