import { makeAccess } from './bcAccess'

// The Business Central pages a person may open, worked out from the
// connection answer (GET business-central/connection). The page and the
// sidebar both use this, so the sidebar lists exactly the pages the module
// opens. The server checks every request again, so a page listed by mistake
// is still refused.

// Which connection this browser last used. Storage can be unavailable (a
// private window, blocked site data), in which case the primary is used.
const CHOSEN_CONNECTION = 'bc.connectionId'
export const rememberedConnection = () => {
    try { return window.localStorage.getItem(CHOSEN_CONNECTION) || '' } catch (failure) { return '' }
}
export const rememberConnection = (id) => {
    try { if (id) window.localStorage.setItem(CHOSEN_CONNECTION, id); else window.localStorage.removeItem(CHOSEN_CONNECTION) } catch (failure) { /* not remembered, nothing else lost */ }
}

// The page says which pages it lists whenever they change (another
// connection chosen, a first sync that makes a stored copy), so the sidebar
// follows without asking the server again.
export const BC_TABS_EVENT = 'bc:tabs'

/** What this user may do here. Without a saved access summary, the Connection page is what an admin had. */
export const bcAccessOf = (info) => makeAccess(info?.access || (info?.canManage ? null : { admin: false, tabs: ['dashboard', 'transactions', 'reports', 'bank', 'einvoice', 'changes', 'data'], actions: [], reports: { all: true, custom: true } }))

/**
 * The pages in the module's order. `nav` is the sidebar's name where the
 * page's own would read as another module's, such as Dashboard.
 */
export const bcTabsFor = (info) => {
    if (!info?.connection) return []
    const stored = info.storageMode === 'stored'
    const access = bcAccessOf(info)
    const canManage = access.canTab('connection')
    return [
        { key: 'dashboard', label: 'Dashboard', nav: 'BC dashboard' },
        { key: 'transactions', label: 'Transactions' },
        { key: 'reports', label: 'Reports', nav: 'BC reports' },
        { key: 'bank', label: 'Bank statements' },
        { key: 'einvoice', label: 'E-Invoicing' },
        // The change log compares Business Central with a stored copy, so it
        // only exists when there is one.
        ...(stored ? [{ key: 'changes', label: 'Changes' }] : []),
        { key: 'accountability', label: 'Accountability' },
        { key: 'data', label: stored ? 'Data Sync' : 'Data' },
        ...(canManage ? [{ key: 'connection', label: 'Connection' }] : []),
        // Who may do what in the module: for admins.
        ...(access.admin ? [{ key: 'access', label: 'Access', nav: 'BC access' }] : []),
    ].filter((entry) => entry.key === 'access' || entry.key === 'connection' || access.canTab(entry.key))
}

/** The page open for a tab in the address: a page the user may not open falls back to the first one they may. */
export const bcActiveTab = (tabs, asked) => (tabs.some((entry) => entry.key === asked) ? asked : (tabs[0]?.key || ''))
