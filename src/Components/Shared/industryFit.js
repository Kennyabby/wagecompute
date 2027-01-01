// Which parts of a page belong to the workspace's industry. A clinic has no
// use for room links or a POS mode in Settings, nor for an accommodation tile
// on its dashboard. What fits is judged by the modules the workspace has.
//
// A workspace without an industry gets true for everything, so its pages stay
// as they were. Nothing here decides access: the server still does that.
//
// Letting out a spot on the premises, such as a snooker or suya stand, is
// something restaurants and hotels do. No module of its own says so, so it is
// judged by the industry. Entries starting with @ are industries.
const LETS_SPACE = ['@restaurants', '@hospitality']
const NEEDS = {
    // Settings, Accounting Links
    'link:orders': ['pos', 'delivery'],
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
    'config:offlineSyncLock': ['pos', 'delivery'],
    'link:shortages': ['pos', 'accommodations', 'delivery', 'delivery-runs', 'forecourt'],
    // Sales
    'sales:rentals': LETS_SPACE,
    'sales:recovery': ['pos', 'accommodations'],
    // Where something can be short and charged to a person.
    staffDebt: ['pos', 'accommodations', 'delivery', 'delivery-runs', 'forecourt'],
    // Dashboard
    'dash:pos': ['pos'],
    'dash:delivery': ['delivery'],
    'dash:accommodations': ['accommodations'],
    'dash:rentals': LETS_SPACE,
    'dash:stock': ['inventory'],
    'dash:purchases': ['purchase'],
}
// Permissions by what their key names. The first match decides.
const PERMISSIONS = [
    [/accom+odation|group_payment/i, ['accommodations']],
    [/delivery/i, ['delivery']],
    [/pos_|_pos$|paid_orders|salesproduct|sales_products|recovery/i, ['pos', 'sales']],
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
    const has = (needs) => all || !needs || needs.some((key) => (key[0] === '@' ? key.slice(1) === industry : enabledModules.includes(key)))
    return {
        chosen: !all,
        part: (name) => has(NEEDS[name]),
        permission: (key) => has((PERMISSIONS.find(([pattern]) => pattern.test(key)) || [])[1]),
        approval: (key) => has(APPROVALS[key]),
    }
}
