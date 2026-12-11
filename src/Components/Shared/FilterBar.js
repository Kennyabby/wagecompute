// A row of filters for a table: one search box and any number of dropdowns.
// The page owns the values and does the filtering (applyFilters below), so
// the same bar works on Central Admin and in a workspace's Settings.
//
// fields: [{ key, label, type: 'search' | 'select', placeholder?, options?: [[value, label], ...] }]
// A select's empty value ('') means "any".
const bar = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end', margin: '8px 0 12px' }
const box = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.78rem', color: '#475569' }
const control = { padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff', fontSize: '0.85rem', minWidth: 130 }

const FilterBar = ({ fields, values, onChange, shown, total }) => {
  const set = (key, value) => onChange({ ...values, [key]: value })
  const active = fields.some((f) => String(values[f.key] || '').trim())
  return (
    <div style={bar} className='filter-bar'>
      {fields.map((f) => (
        <label key={f.key} style={box}>
          <span>{f.label}</span>
          {f.type === 'search' ? (
            <input style={{ ...control, minWidth: 200 }} type='search' placeholder={f.placeholder || 'Type to search'} value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} />
          ) : (
            <select style={control} value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
              <option value=''>Any</option>
              {(f.options || []).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          )}
        </label>
      ))}
      <span style={{ ...box, flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 6 }}>
        <strong>{shown}</strong> of {total}
        {active ? <button type='button' style={{ ...control, minWidth: 0, cursor: 'pointer' }} onClick={() => onChange({})}>Clear</button> : null}
      </span>
    </div>
  )
}

/**
 * rows filtered by values. accessors maps each field key to a function
 * returning the row's value for it: a string compared exactly for selects,
 * or (for search fields) the text to look in, matched on every word typed.
 */
export const applyFilters = (rows, fields, values, accessors) => rows.filter((row) => fields.every((f) => {
  const wanted = String(values[f.key] || '').trim().toLowerCase()
  if (!wanted) return true
  const have = String(accessors[f.key](row) ?? '').toLowerCase()
  if (f.type === 'search') return wanted.split(/\s+/).every((word) => have.includes(word))
  return have === wanted
}))

/** Distinct values of a column, sorted, as select options. */
export const optionsOf = (rows, accessor, label = (v) => v) => [...new Set(rows.map(accessor).filter((v) => v !== undefined && v !== null && v !== ''))]
  .sort((a, b) => String(a).localeCompare(String(b)))
  .map((v) => [String(v).toLowerCase(), label(v)])

export default FilterBar
