// How the screens lead for the workspace's industry. The server sends the
// layout (Billing/industryProfiles.js layoutOf); a workspace without an
// industry gets null and every helper here returns the default unchanged,
// so its menu, first page and dashboard stay exactly as they were.
//
// Ordering only. Nothing here shows a page or a figure the person could not
// see before: the callers still filter by module and permission first.

/** The layout the app was given, from the company profile. */
export const layoutOfCompany = (centralCompany) => centralCompany?.industryGuide?.layout || null

const indexIn = (list, key) => {
    const at = Array.isArray(list) ? list.indexOf(key) : -1
    return at < 0 ? Infinity : at
}

/**
 * `defaults` reordered so the keys named in `preferred` come first, in that
 * order, and the rest follow in their default order. Unknown keys in
 * `preferred` are ignored, and nothing is added or dropped.
 */
export const leadWith = (defaults, preferred) => {
    if (!Array.isArray(preferred) || !preferred.length) return defaults
    return defaults
        .map((key, at) => [key, at])
        .sort((a, b) => (indexIn(preferred, a[0]) - indexIn(preferred, b[0])) || (a[1] - b[1]))
        .map(([key]) => key)
}

/**
 * Side-menu groups ([title, names]) for a layout. The untitled first group
 * (the dashboard) keeps its place; the other groups move up by the first
 * module of theirs the industry names, and inside a group the named modules
 * lead.
 */
export const orderNavGroups = (groups, nav) => {
    if (!Array.isArray(nav) || !nav.length) return groups
    const [top, ...rest] = groups
    const rank = ([, names]) => Math.min(...names.map((name) => indexIn(nav, name)))
    const moved = rest
        .map((group, at) => [group, at])
        .sort((a, b) => (rank(a[0]) - rank(b[0])) || (a[1] - b[1]))
        .map(([[title, names]]) => [title, leadWith(names, nav)])
    return [top, ...moved]
}

/** The industry's name for a module, or the usual one. */
export const wordFor = (layout, key, usual) => {
    const word = layout?.words?.[key]
    return typeof word === 'string' && word.trim() ? word : usual
}
