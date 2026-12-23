// One rule for every module picker (pricing page, signup, offline license
// portal, Settings, renewal screens, Central Admin): picking a module picks
// what it depends on, and a module another picked module depends on cannot be
// taken off until that module is taken off first. The screens used to drop
// the module and quietly add it back, so the click did nothing and nobody saw
// why; now the checkbox is locked and says which module needs it.
//
// The server applies the same dependency expansion to whatever is sent
// (wageserver UserModule/Billing/moduleCatalog.js resolveModuleDependencies),
// so this is about a clear screen, not about what gets billed or granted.

const byKey = (catalog) => new Map((catalog || []).map((m) => [m.key, m]))

// Every module `key` relies on, directly or through another dependency.
const dependencyClosure = (catalog, key) => {
  const map = byKey(catalog)
  const seen = new Set()
  const walk = (k) => (map.get(k)?.deps || []).forEach((dep) => {
    if (!seen.has(dep)) { seen.add(dep); walk(dep) }
  })
  walk(key)
  return seen
}

/** The selection with every dependency added. */
export const withDependencies = (catalog, selection) => {
  const out = new Set(selection || [])
  Array.from(out).forEach((key) => dependencyClosure(catalog, key).forEach((dep) => out.add(dep)))
  return Array.from(out)
}

/** The picked modules that need `key`, so it cannot be taken off. */
export const neededBy = (catalog, selection, key) => {
  const map = byKey(catalog)
  return (selection || [])
    .filter((other) => other !== key && dependencyClosure(catalog, other).has(key))
    .map((other) => map.get(other)?.name || other)
}

/**
 * The HR modules of the other family to the one `key` belongs to. A
 * workspace has basic Payroll or HRM, never both (wageserver moduleCatalog.js),
 * so ticking one takes the other off.
 */
const otherFamily = (catalog, key) => {
  const entry = byKey(catalog).get(key)
  if (entry?.family !== 'hr' || !entry.variant) return []
  return (catalog || []).filter((m) => m.family === 'hr' && m.variant && m.variant !== entry.variant).map((m) => m.key)
}

const variantOf = (catalog, key) => {
  const entry = byKey(catalog).get(key)
  return entry?.family === 'hr' ? entry.variant || null : null
}

/**
 * The free modules that come with the HR family a selection implies: HRM's
 * own parts when the selection holds HRM, basic Employees, Departments,
 * Positions and Attendance otherwise. Other free modules are always listed.
 */
export const freeModulesFor = (catalog, selection) => {
  const family = (selection || []).some((key) => variantOf(catalog, key) === 'advanced') ? 'advanced' : 'basic'
  return (catalog || []).filter((m) => m.tier === 'free' && !(m.family === 'hr' && m.variant && m.variant !== family))
}

/** The modules a desktop licence can have. HRM runs on the hosted platform only. */
export const desktopModules = (catalog) => (catalog || []).filter((m) => m.variant !== 'advanced')

/** The modules in `current` that choosing `selection` replaces, such as basic Payroll when HRM is picked. */
export const replacedBy = (catalog, current, selection) => {
  const others = new Set((selection || []).flatMap((key) => otherFamily(catalog, key)))
  return (current || []).filter((key) => others.has(key))
}

/** The selection after a click on `key`. A module still needed stays. */
export const toggleModuleSelection = (catalog, selection, key) => {
  const current = selection || []
  if (current.includes(key)) {
    return neededBy(catalog, current, key).length ? current : current.filter((k) => k !== key)
  }
  const others = otherFamily(catalog, key)
  return withDependencies(catalog, [...current.filter((k) => !others.includes(k)), key])
}

/** Short note for a locked checkbox, or '' when the module can be taken off. */
export const neededByNote = (catalog, selection, key) => {
  const names = neededBy(catalog, selection, key)
  return names.length ? `Needed by ${names.join(', ')}` : ''
}
