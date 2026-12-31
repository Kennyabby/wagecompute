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
    customers: ['postcredit'],
    folios: ['correctfolio'],
    'price-lists': ['pricing'],
    returns: ['refund'],
    'front-office': ['rateoverride'],
    forecourt: ['wetstock'],
    'landed-cost': ['bill_mismatch'],
    budgets: ['budgets'],
    sites: ['requisition'],
    grants: ['grant_spend'],
    school: ['discounts'],
}

export const MODULE_NAMES = {
    sales: 'Sales',
    accommodation: 'Accommodation',
    purchase: 'Purchase',
    expense: 'Expenses',
    attendance: 'Attendance',
    inventory: 'Inventory',
    assets: 'Assets',
    customers: 'Customers & Vendors',
    folios: 'Folios',
    'price-lists': 'Price lists',
    returns: 'Returns',
    'front-office': 'Front office',
    forecourt: 'Forecourt',
    'landed-cost': 'Landed cost',
    budgets: 'Budgets',
    sites: 'Construction sites',
    grants: 'Grants',
    school: 'School',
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
    postcredit: 'Customer credit limits',
    correctfolio: 'Correct folio lines',
    pricing: 'Sales prices below the floor',
    refund: 'Refunds on returns',
    rateoverride: 'Rate overrides',
    wetstock: 'Wet stock variances',
    bill_mismatch: 'Vendor invoices that do not match',
    budgets: 'Budgets and requests to go over',
    requisition: 'Requisitions from sites',
    grant_spend: 'Spending over a grant budget',
    discounts: 'School discounts and scholarships',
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

// The sections of a module this profile may be put on: admins holding
// everything every one, everyone else those whose approve_<section> they
// hold. None for a login that is turned off.
export const sectionsHeld = (profile, moduleKey) => {
    if (!profile || profile.enableLogin === false) return []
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

// What would come off Approval Rules for this login, given their profile as
// it will be once saved (null when the login is being deleted). The server
// does the same after saving (wageserver UserModule/Approvals/approverPrune.js)
// and answers with the same shape; change both together. Each entry is
// { module, rank, removed, left, whole, afterwards } where afterwards is
// 'ok', 'nofinal' (approvers left, none at the final rank) or 'none'.
export const approvalsLost = (modules, emailid, profile) => {
    const out = []
    Object.entries(modules || {}).forEach(([moduleKey, rules]) => {
        const ids = rules?.approverIds || {}
        const key = Object.keys(ids).find((id) => lower(id) === lower(emailid))
        if (key === undefined) return
        const known = APPROVAL_SECTIONS[lower(moduleKey)]
        const gone = !profile || profile.enableLogin === false
        if (!known && !gone) return
        const entry = ids[key] || {}
        const listed = sectionsOf(entry)
        const wanted = listed.includes('all') ? (known || []) : listed
        const have = sectionsHeld(profile, lower(moduleKey))
        const left = known ? wanted.filter((section) => have.includes(section)) : []
        if (known && left.length === wanted.length && wanted.length) return
        const rankOf = (value) => Number(value?.[rules?.type || 'rank']) || 1
        const final = Math.max(1, Number(rules?.finalLevel) || 1)
        const others = Object.entries(ids).filter(([id]) => id !== key && id !== 'emailid')
        const othersLeft = left.length ? [...others, [key, entry]] : others
        out.push({
            module: lower(moduleKey),
            rank: rankOf(entry),
            removed: wanted.filter((section) => !left.includes(section)),
            left,
            whole: !left.length,
            afterwards: !othersLeft.length ? 'none' : (othersLeft.some(([, value]) => rankOf(value) >= final) ? 'ok' : 'nofinal'),
        })
    })
    return out
}

// The same, in words, for the person making the change.
export const describeApprovalChanges = (changes, who) => (changes || []).map((change) => {
    const moduleName = MODULE_NAMES[change.module] || change.module
    const sections = change.removed.map((section) => SECTION_NAMES[section] || section).join(', ')
    const what = change.whole
        ? `${who} comes off the ${moduleName} workflow (rank ${change.rank}${sections ? `: ${sections}` : ''}).`
        : `${who} stops approving ${sections} on the ${moduleName} workflow (rank ${change.rank}).`
    const after = change.afterwards === 'none'
        ? ` Nobody is listed for ${moduleName} now, so anyone holding its approval permission approves alone.`
        : change.afterwards === 'nofinal'
            ? ` ${moduleName} has nobody at its final rank now, so its requests wait until someone is added in Approval Rules.`
            : ''
    return what + after
})
