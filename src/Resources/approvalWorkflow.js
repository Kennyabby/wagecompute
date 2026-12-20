// Settings > Approval Rules: each module's sections and the rule that
// decides when a Team Access approval checkbox counts. Mirrors
// wageserver/UserModule/Approvals/approvalSections.js and hasWorkflow in
// wageserver/UserModule/Users/modulePermissions.js; change them together.

export const APPROVAL_SECTIONS = {
    sales: ['postsales', 'postaddsalesproduct', 'postrentals', 'postrecovery'],
    accommodation: ['postaccommodation'],
    purchase: ['postpurchase'],
    expense: ['postexpense'],
    attendance: ['postattendance'],
    inventory: ['posttransfer', 'postproduction', 'postdamage', 'postadjustment'],
    assets: ['postasset', 'postdisposal', 'postdepreciation'],
}

export const MODULE_NAMES = {
    sales: 'Sales',
    accommodation: 'Accommodation',
    purchase: 'Purchase',
    expense: 'Expenses',
    attendance: 'Attendance',
    inventory: 'Inventory',
    assets: 'Assets',
}

export const SECTION_NAMES = {
    postsales: 'Sales days',
    postaddsalesproduct: 'Products added to a posted day',
    postrentals: 'Rentals',
    postrecovery: 'Debt and shortage recoveries',
    postaccommodation: 'Accommodation payments',
    postpurchase: 'Purchases',
    postexpense: 'Expenses',
    postattendance: 'Monthly attendance',
    posttransfer: 'Transfer orders',
    postproduction: 'Production orders',
    postdamage: 'Damage and loss',
    postadjustment: 'Stock counts and adjustments',
    postasset: 'Booking assets',
    postdisposal: 'Asset disposals',
    postdepreciation: 'Depreciation',
}

const lower = (value) => String(value || '').trim().toLowerCase()

export const sectionsOf = (entry) => (Array.isArray(entry?.sections) ? entry.sections : ['all']).map(lower).filter(Boolean)

// The module a section belongs to, for links from Team Access.
export const moduleOfSection = (section) => Object.keys(APPROVAL_SECTIONS).find((m) => APPROVAL_SECTIONS[m].includes(lower(section))) || ''

// Whether Approval Rules names a real approver for this section. The saved
// default carries a placeholder key, 'emailid', which is nobody. Once a
// workflow exists, the approve_<section> checkbox alone no longer approves.
export const hasWorkflow = (rules, section) => {
    const wanted = lower(section)
    return Object.entries(rules?.approverIds || {}).some(([key, entry]) => {
        if (!lower(key) || lower(key) === 'emailid') return false
        const sections = sectionsOf(entry)
        return sections.includes('all') || sections.includes(wanted)
    })
}

export const isOnWorkflow = (rules, section, emailid) => {
    const wanted = lower(section)
    const me = lower(emailid)
    return Object.entries(rules?.approverIds || {}).some(([key, entry]) => lower(key) === me && (sectionsOf(entry).includes('all') || sectionsOf(entry).includes(wanted)))
}

// The owner, or an admin still holding everything. An admin the owner
// narrowed goes on the sections whose approve_ box is ticked for them.
const isAdminProfile = (profile) => lower(profile?.access) === 'admin' || (profile?.permissions || []).map(lower).includes('all')

// The sections of a module this profile may be put on: admins every one,
// everyone else those whose approve_<section> they hold.
export const sectionsHeld = (profile, moduleKey) => {
    const known = APPROVAL_SECTIONS[moduleKey] || []
    if (isAdminProfile(profile)) return known
    const held = (profile?.permissions || []).map(lower)
    return known.filter((section) => held.includes(`approve_${section}`))
}

// Whether an older-style request (the Approvals collection) waits for this
// person now. cfg is getApprovalConfig's answer for the request's module and
// section. The same test postApprovalUpdate in App.js makes before it records
// a decision: not your own request, not already approved by you, and above
// the highest rank approved so far. Records written before ranks were kept
// count their approvers instead.
export const waitsForMe = (item, me, cfg) => {
    if (!item || item.approved || item.message || !cfg?.isApprover) return false
    if (lower(item.handlerId) === lower(me)) return false
    if ((item.approvers || []).some((id) => lower(id) === lower(me))) return false
    const ranked = Array.isArray(item.approvals)
    const top = ranked ? item.approvals.reduce((most, a) => Math.max(most, Number(a?.level) || 0), 0) : (item.approvers || []).length
    const level = Number(cfg.level) || 1
    return ranked ? level > top : top <= level
}
