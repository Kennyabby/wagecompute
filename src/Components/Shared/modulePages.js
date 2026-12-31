// The pages a user can be sent to first after signing in. Each opens at
// '/<key>' and is reachable when the workspace has one of `modules` enabled
// and the user holds that same permission, the same rule SideNav uses for its
// menu. Kept in one place so the choice in Settings and the redirect after
// login cannot disagree about what a module is called or who can open it.
export const MODULE_PAGES = [
    { key: 'dashboard', label: 'Dashboard', modules: ['dashboard'] },
    { key: 'journals', label: 'Journals & COA', modules: ['journals', 'reports'] },
    { key: 'employees', label: 'Employees', modules: ['employees'] },
    { key: 'departments', label: 'Departments', modules: ['departments'] },
    { key: 'positions', label: 'Positions', modules: ['positions'] },
    { key: 'attendance', label: 'Attendance', modules: ['attendance'] },
    { key: 'payroll', label: 'Payroll', modules: ['payroll'] },
    // HRM permissions are held on the server (hrmAccess.js), so anyone on a
    // workspace with HRM can open the page; it shows what they hold.
    { key: 'hrm', label: 'HRM', modules: ['hrm-employees'], open: true },
    { key: 'inventory', label: 'Inventory', modules: ['inventory'] },
    { key: 'assets', label: 'Assets', modules: ['assets'] },
    { key: 'sales', label: 'Sales', modules: ['sales'] },
    { key: 'business-partners', label: 'Customers & Vendors', modules: ['business-partners'] },
    { key: 'pos', label: 'POS', modules: ['pos'] },
    { key: 'delivery', label: 'Order Delivery', modules: ['delivery'] },
    { key: 'accommodations', label: 'Accommodation', modules: ['accommodations'] },
    { key: 'folios', label: 'Folios', modules: ['folios'] },
    { key: 'price-lists', label: 'Price lists', modules: ['price-lists'] },
    { key: 'returns', label: 'Returns', modules: ['returns'] },
    { key: 'front-office', label: 'Front office', modules: ['front-office'] },
    { key: 'kitchen', label: 'Kitchen', modules: ['kitchen'] },
    { key: 'forecourt', label: 'Forecourt', modules: ['forecourt'] },
    { key: 'landed-cost', label: 'Landed cost', modules: ['landed-cost'] },
    { key: 'recurring-billing', label: 'Recurring billing', modules: ['recurring-billing'] },
    { key: 'delivery-runs', label: 'Delivery runs', modules: ['delivery-runs'] },
    { key: 'cost-lines', label: 'Cost lines', modules: ['cost-lines'] },
    { key: 'budgets', label: 'Budgets', modules: ['budgets'] },
    { key: 'asset-care', label: 'Asset custody and maintenance', modules: ['asset-care'] },
    { key: 'projects', label: 'Projects and timesheets', modules: ['projects'] },
    { key: 'sites', label: 'Construction sites', modules: ['sites'] },
    { key: 'grants', label: 'Grants and distributions', modules: ['grants'] },
    { key: 'fleet', label: 'Fleet and haulage', modules: ['fleet'] },
    { key: 'farm', label: 'Farm', modules: ['farm'] },
    { key: 'manufacturing', label: 'Work orders and material planning', modules: ['manufacturing'] },
    { key: 'school', label: 'School', modules: ['school'] },
    { key: 'clinic', label: 'Clinic', modules: ['clinic'] },
    { key: 'controlled', label: 'Controlled products', modules: ['controlled'] },
    { key: 'purchase', label: 'Purchases', modules: ['purchase'] },
    { key: 'expenses', label: 'Expenses', modules: ['expenses'] },
    { key: 'business-central', label: 'Business Central', modules: ['business-central'] },
    { key: 'settings', label: 'Settings', modules: ['settings'] },
]

// Pages follow the ticked list for admins too, since the owner can narrow
// an admin. The owner (access 'admin') and anyone saved with 'all' open everything.
const isAdminRecord = (record) => record?.access === 'admin' || (record?.permissions || []).includes('all')

/**
 * The pages someone with these permissions could open. `enabledModules` is
 * the workspace's list; when it is not known yet, permissions alone decide,
 * and the page itself still refuses a module the workspace does not have.
 */
export const openablePages = ({ permissions = [], admin = false } = {}, enabledModules) => {
    const held = new Set(permissions)
    const all = admin || held.has('all')
    return MODULE_PAGES.filter((page) => page.modules.some((module) => (
        // An open page follows the workspace alone, and only a workspace known to have it.
        page.open ? !!enabledModules?.includes(module)
            : (!enabledModules || enabledModules.includes(module)) && (all || held.has(module))
    )))
}

/**
 * The path to open first for this signed-in record, from the default module
 * chosen for it in Settings. Null when none was chosen, or the user can no
 * longer open it, so the caller keeps its usual behaviour.
 */
export const landingPathOf = (record, enabledModules) => {
    const key = record?.defaultModule
    if (!key) return null
    const reachable = openablePages({ permissions: record.permissions || [], admin: isAdminRecord(record) }, enabledModules)
    return reachable.some((page) => page.key === key) ? `/${key}` : null
}

// Where someone without a default module starts: the first of these they
// hold, then any other page they can open.
const FIRST_PAGES = ['sales', 'accommodations', 'pos', 'delivery', 'inventory', 'assets', 'expenses', 'purchase', 'attendance', 'employees']

const keyOfPath = (path) => {
    const key = String(path || '').replace(/^\/+/, '').split(/[/?#]/)[0]
    // Journals also answers to /reports (Dashboard.js).
    return key === 'reports' ? 'journals' : key
}

/** Whether this address is one of the workspace modules, '/sales' or 'sales'. */
export const isModulePath = (path) => MODULE_PAGES.some((page) => page.key === keyOfPath(path))

/**
 * Whether this record's permissions open the module at this address. An open
 * page (HRM) needs no permission here; the page refuses a workspace without it.
 */
export const canOpenPath = (record, path) => (
    MODULE_PAGES.some((page) => page.open && page.key === keyOfPath(path))
    || openablePages({ permissions: record?.permissions || [], admin: isAdminRecord(record) })
        .some((page) => page.key === keyOfPath(path))
)

/** The path to open at sign-in. Null when the record can open nothing. */
// `industryHome` is the workspace industry's own order (Shared/industryLayout.js);
// it goes before FIRST_PAGES, and a workspace without an industry passes none.
export const homePathOf = (record, enabledModules, industryHome) => {
    const chosen = landingPathOf(record, enabledModules)
    if (chosen) return chosen
    const keys = openablePages({ permissions: record?.permissions || [], admin: isAdminRecord(record) }, enabledModules).map((page) => page.key)
    const order = Array.isArray(industryHome) && industryHome.length ? [...industryHome, ...FIRST_PAGES] : FIRST_PAGES
    const first = order.find((key) => keys.includes(key)) || keys[0]
    return first ? `/${first}` : null
}
