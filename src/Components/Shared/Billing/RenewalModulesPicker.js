import './Billing.css'
import { toggleModuleSelection, neededByNote } from '../../../Resources/moduleSelection'

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const sameSet = (a = [], b = []) => a.length === b.length && a.every((k) => b.includes(k))

/**
 * One month's price for a selection, added up the way the server prices it
 * (wageserver chooseRenewalModules and priceTenantCycle): module by module,
 * except that a tenant with no modules set yet keeps its flat plan price
 * while it keeps every module. The server prices the selection again when it
 * is sent, and that is the figure charged.
 */
export const renewalMonthlyNaira = (quote, selected) => {
  if (!quote?.modules) return quote?.monthlyNaira ?? null
  if (quote.flatPlan && sameSet(selected, quote.currentModules)) return quote.flatPlan.amountNaira
  const prices = new Map(quote.modules.map((m) => [m.key, Number(m.priceNaira) || 0]))
  return (selected || []).reduce((sum, key) => sum + (prices.get(key) || 0), 0)
}

/** True when the selection differs from what the workspace has now. */
export const modulesChanged = (quote, selected) => !!quote?.currentModules && !sameSet(selected, quote.currentModules)

// The modules a renewal pays for. It starts from the modules the workspace
// has working now; any can be taken off except one another picked module
// needs (moduleSelection.js), and others can be added.
const RenewalModulesPicker = ({ quote, selected, onChange, disabled = false }) => {
  if (!quote?.modules?.length) return null
  const current = quote.currentModules || []
  const removed = current.filter((k) => !selected.includes(k))
  const added = selected.filter((k) => !current.includes(k))
  const nameOf = (key) => quote.modules.find((m) => m.key === key)?.name || key
  return (
    <fieldset className='billing-modules' disabled={disabled}>
      <legend>Modules to renew</legend>
      <p className='billing-modules-help'>
        Ticked modules are the ones working in this workspace now. Untick any you no longer need, or tick others to add them.
      </p>
      <div className='billing-modules-grid'>
        {quote.modules.map((m) => {
          const note = neededByNote(quote.modules, selected, m.key)
          const isOn = selected.includes(m.key)
          return (
            <label key={m.key} className={`billing-module-chip${isOn ? ' on' : ''}${note ? ' locked' : ''}`} title={note}>
              <input
                type='checkbox'
                checked={isOn}
                disabled={!!note}
                onChange={() => onChange(toggleModuleSelection(quote.modules, selected, m.key))}
              />
              <span className='billing-module-name'>
                {m.name}
                {note && <small className='module-needed-note'>{note}</small>}
                {!note && current.includes(m.key) && <small>Working now</small>}
              </span>
              <span className='billing-module-price'>{m.priceNaira > 0 ? `${naira(m.priceNaira)}/mo` : 'No price set'}</span>
            </label>
          )
        })}
      </div>
      {quote.flatPlan && !modulesChanged(quote, selected) && (
        <p className='billing-modules-help'>{`Every module is on your ${quote.flatPlan.name} plan at ${naira(quote.flatPlan.amountNaira)} a month. Changing the modules prices them one by one.`}</p>
      )}
      {selected.includes('hrm') && (
        <p className='billing-modules-help'>HRM replaces basic Payroll. Your pay slips, attendance and employee records keep working in basic Payroll until they are moved to HRM, and nothing is lost.</p>
      )}
      {(removed.length > 0 || added.length > 0) && (
        <p className='billing-modules-change'>
          {[
            removed.length ? `Switched off once this payment is confirmed: ${removed.map(nameOf).join(', ')}.` : '',
            added.length ? `Added once this payment is confirmed: ${added.map(nameOf).join(', ')}.` : '',
          ].filter(Boolean).join(' ')}
        </p>
      )}
    </fieldset>
  )
}

export default RenewalModulesPicker
