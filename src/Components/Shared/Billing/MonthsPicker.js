import './Billing.css'

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`

// How many months a payment covers, chosen before any Paystack checkout or
// bank transfer invoice. `monthlyNaira` is the tenant's own monthly price
// (wageserver /billing/invoice/quote); the server prices the payment again
// and is the one whose figure is charged.
const MonthsPicker = ({ months, onChange, monthlyNaira = null, vatRatePercent = null, maxMonths = 12, disabled = false, label = 'Billing period' }) => {
    const options = Array.from({ length: Math.max(1, maxMonths) }, (_, i) => i + 1)
    const subtotal = monthlyNaira != null ? Number(monthlyNaira) * months : null
    const vat = subtotal != null && vatRatePercent != null ? Math.round(subtotal * vatRatePercent) / 100 : null
    return (
        <div className='billing-months'>
            <label className='billing-months-field'>
                <span>{label}</span>
                <select value={months} onChange={(e) => onChange(Number(e.target.value))} disabled={disabled}>
                    {options.map((n) => <option key={n} value={n}>{plural(n, 'month')}</option>)}
                </select>
            </label>
            {subtotal != null && (
                <div className='billing-months-total'>
                    <strong>{naira(subtotal)}</strong>
                    <span>{`${plural(months, 'month')} at ${naira(monthlyNaira)} a month${vat != null ? `. A bank transfer invoice adds ${vatRatePercent}% VAT (${naira(vat)}), ${naira(subtotal + vat)} in all.` : ''}`}</span>
                </div>
            )}
        </div>
    )
}

export default MonthsPicker
