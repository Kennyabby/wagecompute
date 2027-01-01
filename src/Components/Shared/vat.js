import { useContext, useMemo } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { VAT_LABELS, VAT_SHORT, VAT_TYPES, rateOf, round2, vatChoice, vatInOrder, vatOn, vatRuns, vatSettingsOf, vatSummary, withTillPrice } from '../../Resources/vatRules'
import { Field } from './ui/kit'

// VAT as the forms show it. An admin sets it up in Settings, VAT. The server
// works every figure out again when a record is saved (wageserver
// Vat/vatPostings.js) and ignores what the form sent, so this only shows what
// will be stored.

const money = (value) => `₦${round2(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const localDay = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }

export const vatSettingsIn = (settings) => vatSettingsOf((Array.isArray(settings) ? settings : []).find((entry) => entry?.name === 'vat'))

const COST_SECTIONS = ['Expenses', 'Cost of Goods Sold']
/** Whether accounts of this section say a VAT of their own. */
export const costSection = (name) => COST_SECTIONS.includes(name)
const costAccounts = (chart) => (Array.isArray(chart) ? chart : []).filter((section) => costSection(section?.name)).flatMap((section) => section.accounts || [])

/**
 * { settings, on, runs(day), accountVat({ code } or { name }) }. on: VAT is
 * worked out on something dated today. accountVat: the expense account where
 * it has a VAT choice, or null.
 */
export const useVat = () => {
    const { settings: all, chartOfAccounts } = useContext(ContextProvider) || {}
    const settings = useMemo(() => vatSettingsIn(all), [all])
    const said = useMemo(() => costAccounts(chartOfAccounts).filter((account) => VAT_TYPES.includes(account.vatType)), [chartOfAccounts])
    return {
        settings,
        on: vatRuns(settings, localDay()),
        runs: (day) => vatRuns(settings, day),
        accountVat: ({ code, name }) => said.find((account) => (code ? Number(account['g/l code']) === Number(code) : !!name && String(account.name || '').trim() === String(name).trim())) || null,
    }
}

/**
 * Products as a till shows and sells them: a VAT exclusive price has its VAT
 * added. Only for reading. The plain list is what is saved on the device.
 */
export const useTillProducts = (products) => {
    const { settings, on } = useVat()
    return useMemo(() => (on ? (products || []).map((product) => withTillPrice(product, settings, localDay())) : products), [products, settings, on])
}

/** The VAT inside a till order for its receipt, or null while VAT is off. */
export const receiptVat = ({ order, vip, products, settings }) => {
    const day = order.postingDate || localDay()
    if (!order.vat && !vatRuns(settings, day)) return null
    const inside = order.vat || vatInOrder({ items: order.items, total: Number(order.totalSales) || 0, vip, productOf: (item) => (products || []).find((product) => product.i_d === item.i_d), settings })
    return { ...inside, taxId: settings.taxId, registrationNo: settings.registrationNo }
}

/** "VAT 7.5%, inside the price", "Zero rated" and so on, for one line. */
export const vatWords = (vat) => {
    if (!vat) return ''
    if (vat.type === 'inclusive') return `${vat.rate}%, in the price`
    if (vat.type === 'exclusive') return `${vat.rate}%, added`
    return VAT_SHORT[vat.type] || ''
}

/** What a form's line carries: { type, rate, net, tax, gross }. */
export const lineVat = ({ line, product = null, account = null, partner = null, area, side = 'sale', settings }) => {
    const own = product || (!line.productId && VAT_TYPES.includes(line.vatType) ? { vatType: line.vatType, vatCode: line.vatCode } : line.productId ? null : account)
    const { type, rate } = vatChoice({ product: own, partner, area, side, settings })
    const amount = round2((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) - (Number(line.discount) || 0))
    return { type, rate, ...vatOn(amount, type, rate) }
}

export const vatTotals = (worked) => {
    const sum = (key) => round2(worked.reduce((total, line) => total + line[key], 0))
    return { net: sum('net'), tax: sum('tax'), gross: sum('gross'), lines: vatSummary(worked) }
}

const NAMES = { zero: 'Zero rated', exempt: 'Exempt' }

/**
 * The amount without VAT, the VAT at each rate and the total. vat is what a
 * record stores ({ net, tax, lines }) or what vatTotals returns.
 */
export const VatFigures = ({ vat, total, withheld = 0, className = '' }) => {
    if (!vat) return null
    const lines = vat.lines || []
    return (
        <dl className={`ux-facts vat-figures ${className}`.trim()}>
            <div><dt>Before VAT</dt><dd>{money(vat.net)}</dd></div>
            {lines.filter((line) => line.type === 'standard').map((line) => <div key={line.rate}><dt>VAT at {line.rate}%</dt><dd>{money(line.tax)}</dd></div>)}
            {lines.filter((line) => NAMES[line.type] && line.net).map((line) => <div key={line.type}><dt>{NAMES[line.type]}</dt><dd>{money(line.net)} carries no VAT</dd></div>)}
            <div><dt>Total</dt><dd><strong>{money(total ?? vat.gross ?? vat.net + vat.tax)}</strong></dd></div>
            {withheld > 0 ? <div><dt>VAT kept back for the tax office</dt><dd>{money(withheld)}</dd></div> : null}
        </dl>
    )
}

/**
 * The choice of inclusive, exclusive, zero rated or exempt. first is the
 * empty answer's wording; required fields say "Choose". extra adds answers of
 * the form's own, such as "As each product is set".
 */
export const VatSelect = ({ label = 'VAT', value, onChange, first = 'Choose', extra = [], skip = [], hint, disabled, wide, bare = false, ariaLabel }) => {
    const select = (
        <select value={value || ''} disabled={disabled} aria-label={bare ? ariaLabel || label : undefined} onChange={(event) => onChange(event.target.value)}>
            <option value=''>{first}</option>
            {extra.map(([key, words]) => <option key={key} value={key}>{words}</option>)}
            {VAT_TYPES.filter((type) => !skip.includes(type)).map((type) => <option key={type} value={type}>{bare ? VAT_SHORT[type] : VAT_LABELS[type]}</option>)}
        </select>
    )
    return bare ? select : <Field label={label} hint={hint} wide={wide}>{select}</Field>
}

/** Which rate a product follows. Shown only where there is more than one. */
export const VatRate = ({ settings, type, value, onChange, disabled }) => {
    if (type === 'zero' || type === 'exempt' || settings.rates.length < 2) return null
    return (
        <Field label='VAT rate'>
            <select value={value || 'standard'} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
                {settings.rates.map((rate) => <option key={rate.code} value={rate.code}>{rate.name}, {rateOf(settings, rate.code)}%</option>)}
            </select>
        </Field>
    )
}
