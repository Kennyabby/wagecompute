// Which parts of a page belong to the workspace's industry. A clinic has no
// use for room links or a POS mode in Settings, nor for an accommodation tile
// on its dashboard. What fits is judged by the modules the workspace has.
//
// A workspace without an industry gets true for everything, so its pages stay
// as they were. Nothing here decides access: the server still does that.
//
// Letting out a spot on the premises, such as a snooker or suya stand, is
// something restaurants and hotels do. No module of its own says so, so it is
// judged by the industry. Entries starting with @ are industries, and a+b
// needs both.
const LETS_SPACE = ['@restaurants', '@hospitality']
// Food made and served: a kitchen, a bar, tables and a menu to read. Any
// workspace that adds the Kitchen module counts, whatever its industry.
const SERVES_FOOD = ['@restaurants', '@hospitality', 'kitchen']
const NEEDS = {
    // Settings, Accounting Links
    'link:orders': ['pos'],
    'link:inventory': ['inventory'],
    'link:purchase': ['purchase'],
    'link:vendors': ['business-partners', 'purchase'],
    'link:sales': ['sales', 'pos'],
    'link:corporateSales': ['sales', 'business-partners'],
    'link:accommodations': ['accommodations'],
    'link:rentals': LETS_SPACE,
    'link:payroll': ['payroll', 'hrm'],
    'link:assets': ['assets'],
    // Settings, General Config
    'config:posSettings': ['pos'],
    'config:posReconciliation': ['pos'],
    'config:offlineSyncLock': ['pos'],
    'link:shortages': ['pos', 'accommodations', 'delivery', 'delivery-runs', 'forecourt'],
    // Sales
    'sales:rentals': LETS_SPACE,
    'sales:recovery': ['pos', 'accommodations'],
    'sales:kitchen': SERVES_FOOD,
    'sales:accommodations': ['accommodations'],
    // Point of sale
    till: ['pos'],
    // The closing count is checked against what the till sold.
    'inventory:reconcile': ['pos'],
    'pos:restaurant': SERVES_FOOD,
    'receipts:kitchen': SERVES_FOOD,
    // Products
    'product:vip': SERVES_FOOD,
    'product:shortRest': ['accommodations'],
    'product:menu': SERVES_FOOD,
    // Where something can be short and charged to a person.
    staffDebt: ['pos', 'accommodations', 'delivery', 'delivery-runs', 'forecourt'],
    // Dashboard
    'dash:pos': ['pos'],
    'dash:delivery': ['pos+delivery'],
    // Order Delivery hands out what was ordered at the till. A distributor or
    // a haulier with no till has nothing there, and uses Delivery runs.
    'page:delivery': ['pos+delivery'],
    'dash:accommodations': ['accommodations'],
    'dash:rentals': LETS_SPACE,
    'dash:stock': ['inventory'],
    'dash:purchases': ['purchase'],
}
// Permissions by what their key names. The first match decides.
const PERMISSIONS = [
    [/accom+odation|group_payment/i, ['accommodations']],
    [/^delivery$|pos_deliveries|multiple_deliveries/i, ['pos+delivery']],
    [/delivery/i, ['delivery']],
    [/pos_|_pos$|paid_orders/i, ['pos']],
    [/salesproduct|sales_products|recovery/i, ['pos', 'sales']],
    [/rental/i, LETS_SPACE],
    [/sales|postcredit/i, ['sales', 'pos', 'business-partners']],
    [/purchase/i, ['purchase']],
    [/asset|depreciation|disposal/i, ['assets']],
    [/transfer|production|damage|adjustment|inventory|product_details/i, ['inventory']],
    [/payroll/i, ['payroll', 'hrm']],
]
// Approval Rules name their modules in the singular.
const APPROVALS = { sales: ['sales', 'pos'], accommodation: ['accommodations'], purchase: ['purchase'], expense: ['expenses'], attendance: ['attendance', 'hrm'], inventory: ['inventory'], assets: ['assets'], customers: ['business-partners', 'sales'] }

const industryOf = (centralCompany) => {
    const industry = centralCompany?.industryGuide?.industry || centralCompany?.industry
    return industry && industry !== 'general' ? industry : ''
}

/** Whether a named part, such as 'link:accommodations', fits this workspace. */
export const fitsIndustry = (centralCompany, enabledModules) => {
    const industry = industryOf(centralCompany)
    const all = !industry || !Array.isArray(enabledModules)
    const one = (key) => (key[0] === '@' ? key.slice(1) === industry : enabledModules.includes(key))
    const has = (needs) => all || !needs || needs.some((entry) => entry.split('+').every(one))
    return {
        chosen: !all,
        part: (name) => has(NEEDS[name]),
        permission: (key) => has((PERMISSIONS.find(([pattern]) => pattern.test(key)) || [])[1]),
        approval: (key) => has(APPROVALS[key]),
    }
}
