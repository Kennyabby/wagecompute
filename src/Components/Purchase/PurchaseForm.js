import { useMemo, useState } from 'react'
import { Button, Check, Empty, Field, Notice, Paged, SearchBox, SlideOver, Stat } from '../Shared/ui/kit'
import { blankLines, countOf, figure, filledLines, halfLines, inUnit, keyOf, money, round2, salesValueOf, stockNow, sumOf, today, withQuantity } from './purchaseFields'
import { CostLineFields, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'

const FIRST = { purchaseDepartment: '', vendorId: '', purchaseHandler: '', itemCategory: '', location: '' }

/**
 * A new purchase, or the goods of an order arriving. In 'receive' the order's
 * details stay as recorded and only the lines and the date change.
 */
const PurchaseForm = ({
    mode = 'new', record = null, start = null, tracksExpiry = false, approver, admin, seesStock, departments, vendors, employees, categories, locations, defaultLocation, uoms, products,
    steps = null, vatOn = false, busy, problem, onSave, onClose, onAddVendor, onSetLocations,
}) => {
    const receiving = mode === 'receive'
    const [keepRest, setKeepRest] = useState(true)
    const [invoice, setInvoice] = useState({ now: false, vendorInvoiceNo: '', invoiceDate: today() })
    // A rejected request comes back with what was sent, to be changed and sent again.
    const source = receiving ? record : start?.fields
    const [fields, setFields] = useState(() => (source ? { ...FIRST, ...Object.fromEntries(Object.keys(FIRST).map((key) => [key, source[key] || ''])) } : FIRST))
    const [date, setDate] = useState(() => (receiving ? (record.postingDate || today()) : start?.date && start.date <= today() ? start.date : today()))
    const ordered = useMemo(() => (receiving ? (record.data?.validEntries || []).map((line) => ({ ...line })) : []), [receiving, record])
    const [lines, setLines] = useState(() => {
        if (receiving) return ordered
        const sent = new Map((start?.lines || []).map((line) => [line.productId, line]))
        return blankLines(products, start?.fields?.itemCategory || '', uoms).map((line) => (sent.has(line.productId) ? { ...line, ...sent.get(line.productId) } : line))
    })
    const [query, setQuery] = useState('')
    const [onlyFilled, setOnlyFilled] = useState(receiving || !!start)
    const [onlyHalf, setOnlyHalf] = useState(false)
    const [more, setMore] = useState(false)
    const costs = useCostLines()
    const [costLines, setCostLines] = useState(() => source?.costLines || [])
    const [tried, setTried] = useState(false)

    const set = (name) => (event) => {
        const value = event.target.value
        setFields((was) => ({ ...was, [name]: value }))
        if (name === 'itemCategory') {
            // Lines already filled in stay when the new category still has them.
            setLines((was) => {
                const kept = new Map(was.filter((line) => Number(line.quantity) || Number(line.totalCost)).map((line) => [line.productId, line]))
                return blankLines(products, value, uoms).map((line) => kept.get(line.productId) || line)
            })
        }
    }
    const change = (productId, name, value) => setLines((was) => was.map((line) => {
        if (line.productId !== productId) return line
        if (name === 'quantity') return withQuantity(line, value, uoms)
        if (name === 'expiryDate' || name === 'batchNo') return { ...line, [name]: value }
        return { ...line, [name]: value === '' ? '' : Number(value) }
    }))
    const addOthers = () => {
        // Only someone who approves purchases receives goods that were not ordered.
        setMore(true)
        setOnlyFilled(false)
        setLines((was) => {
            const have = new Set(was.map((line) => line.productId))
            return [...was, ...blankLines(products, fields.itemCategory, uoms).filter((line) => !have.has(line.productId))]
        })
    }

    const filled = filledLines(lines)
    const half = halfLines(lines)
    const amount = sumOf(filled, 'totalCost')
    const quantity = sumOf(filled, 'baseQuantity')
    const salesValue = salesValueOf(filled, products)
    const approvedAmount = receiving ? sumOf(ordered, 'totalCost') || Number(record.purchaseAmount) || 0 : 0
    const orderedIds = new Set(ordered.map((line) => line.productId))
    // Ordered and not all here. The rest can stay on order.
    const short = receiving ? ordered.filter((line) => round2(Number(line.baseQuantity) - (Number(lines.find((entry) => entry.productId === line.productId)?.baseQuantity) || 0)) > 0) : []
    const twoSteps = receiving && !!steps?.settings?.enabled
    const invoicing = receiving && (twoSteps ? steps.may?.both && invoice.now : vatOn)
    const beyond = receiving && !approver && (amount > approvedAmount + 0.01 || filled.some((line) => !orderedIds.has(line.productId)))
    const vendor = vendors.find((entry) => String(entry._id) === String(fields.vendorId))
    // New work goes to vendors still in use. A vendor chosen before stays shown.
    const choosable = vendors.filter((entry) => entry.status !== 'inactive' || String(entry._id) === String(fields.vendorId))
    // What is filled in so far, kept while a new vendor is added elsewhere.
    const addVendor = onAddVendor ? () => onAddVendor({ fields: { ...fields, costLines }, date, lines: lines.filter((line) => Number(line.quantity) || Number(line.totalCost) || Number(line.baseQuantity)) }) : undefined
    const stockOf = (productId) => stockNow(products.find((product) => product.i_d === productId))
    const unitName = (code) => uoms.find((entry) => keyOf(entry.code) === keyOf(code))?.name || code || '-'

    const shown = useMemo(() => {
        const words = keyOf(query).split(/\s+/).filter(Boolean)
        const halfIds = new Set(half.map((line) => line.productId))
        return lines.filter((line) => (!onlyFilled || Number(line.quantity) || Number(line.totalCost))
            && (!onlyHalf || halfIds.has(line.productId))
            && words.every((word) => keyOf(`${line.name} ${line.productId}`).includes(word)))
    }, [lines, query, onlyFilled, onlyHalf, half])

    const missing = [
        !fields.purchaseDepartment && 'the department',
        !fields.vendorId && 'the vendor',
        !fields.purchaseHandler && 'who handled it',
        !fields.location && !defaultLocation && 'where the goods go',
        !filled.length && 'at least one product with a quantity and an amount',
        twoSteps && invoicing && !invoice.vendorInvoiceNo.trim() && "the number on the vendor's invoice",
    ].filter(Boolean)
    const future = date > today()
    const ready = !missing.length && !half.length && !future && !beyond

    const submit = () => {
        setTried(true)
        if (!ready || busy) return
        onSave({
            fields: {
                ...fields,
                vendorNo: vendor?.vendorNo || record?.vendorNo || '',
                vendorName: vendor?.name || record?.vendorName || '',
                purchaseVendor: vendor?.name || record?.purchaseVendor || '',
                purchaseAmount: amount,
                purchaseQuantity: quantity,
                purchaseUOM: 'units',
                ...(costLines.length ? { costLines } : {}),
                ...(admin ? { salesAmount: salesValue } : {}),
            },
            lines: filled.map(({ index, ...line }) => ({ ...line, totalCost: round2(line.totalCost) })),
            date,
            ...(receiving ? { keepRest: short.length > 0 && keepRest, ...(invoicing ? { invoice: { vendorInvoiceNo: invoice.vendorInvoiceNo.trim(), invoiceDate: invoice.invoiceDate } } : {}) } : {}),
        })
    }

    const putBack = () => { setLines(ordered.map((line) => ({ ...line }))); setMore(false); setOnlyFilled(true) }
    const title = receiving ? `Receive goods, ${record.documentNo || 'purchase'}` : 'New purchase'
    const action = receiving ? (twoSteps && invoicing ? 'Receive and invoice' : 'Receive goods') : approver ? 'Record purchase' : 'Send for approval'
    const activeEmployees = employees.filter((person) => !person.dismissalDate || String(person.i_d) === String(fields.purchaseHandler))

    return (
        <SlideOver
            wide
            className='pur-form'
            title={title}
            subtitle={receiving ? `Ordered ${money(approvedAmount)} from ${record.vendorName || record.purchaseVendor || 'the vendor'}` : approver ? 'It is recorded as an order. Receive the goods from it when they arrive.' : 'Someone who approves purchases sees it before it is recorded.'}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : action}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {!receiving && !vendors.length ? (
                <div className='ux-message'><Notice tone='warn' title='No vendors yet' action={addVendor ? <Button small onClick={addVendor}>Add a vendor</Button> : null}>Every purchase is from a registered vendor, so what is owed to them can be tracked. {addVendor ? '' : 'Ask someone with Customers and Vendors access to add one.'}</Notice></div>
            ) : null}
            {!locations.length && !defaultLocation ? (
                <div className='ux-message'><Notice tone='warn' title='No place to receive goods into' action={onSetLocations ? <Button small onClick={onSetLocations}>Set up locations</Button> : null}>Settings has no location marked for purchases. {onSetLocations ? '' : 'Ask a workspace admin to set one up.'}</Notice></div>
            ) : null}
            <div className='pur-fields'>
                <Field label='Department'>
                    <select value={fields.purchaseDepartment} disabled={receiving} onChange={set('purchaseDepartment')}>
                        <option value=''>Choose a department</option>
                        {departments.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                </Field>
                <Field label='Vendor' hint={!receiving ? (addVendor ? 'Only registered vendors are listed. Not there yet? Press New vendor below.' : 'Only registered vendors are listed.') : undefined}>
                    <select value={fields.vendorId} disabled={receiving} onChange={set('vendorId')}>
                        <option value=''>Choose a vendor</option>
                        {choosable.map((entry) => <option key={entry._id} value={entry._id}>{entry.name || 'No name'}{entry.vendorNo ? ` (${entry.vendorNo})` : ''}{entry.status === 'inactive' ? ', no longer used' : ''}</option>)}
                        {fields.vendorId && !vendor && vendors.length ? <option value={fields.vendorId}>{record?.vendorName || record?.purchaseVendor || 'A vendor'} (no longer registered)</option> : null}
                    </select>
                </Field>
                <Field label='Handled by'>
                    <select value={fields.purchaseHandler} disabled={receiving} onChange={set('purchaseHandler')}>
                        <option value=''>Choose who handled it</option>
                        {activeEmployees.map((person) => <option key={person.i_d} value={person.i_d}>{`${person.firstName || ''} ${person.lastName || ''}`.trim()} ({person.i_d}){person.position ? `, ${person.position}` : ''}</option>)}
                    </select>
                </Field>
                <Field label='Category'>
                    <select value={keyOf(fields.itemCategory)} disabled={receiving} onChange={set('itemCategory')}>
                        <option value=''>Every category</option>
                        {categories.map((entry) => <option key={entry.code} value={keyOf(entry.code)}>{entry.name}</option>)}
                    </select>
                </Field>
                <Field label='Goods go to' hint={defaultLocation ? `Leave it as it is for ${defaultLocation}.` : undefined}>
                    <select value={fields.location} disabled={receiving} onChange={set('location')}>
                        <option value=''>{defaultLocation ? `The purchase location (${defaultLocation})` : 'Choose a location'}</option>
                        {locations.map((name) => <option key={name} value={name}>{name}</option>)}
                        {fields.location && !locations.includes(fields.location) ? <option value={fields.location}>{fields.location} (no longer takes purchases)</option> : null}
                    </select>
                </Field>
                <Field label={receiving ? 'Date received' : 'Date'} hint={future ? 'A date in the future cannot be used.' : undefined}>
                    <input type='date' value={date} max={today()} onChange={(event) => setDate(event.target.value)} />
                </Field>
            </div>
            {!receiving && addVendor && vendors.length ? <div className='pur-more'><Button small onClick={addVendor}>New vendor</Button></div> : null}

            <CostLineFields costs={costs} value={costLines} onChange={setCostLines} disabled={busy || receiving} note={receiving ? 'Chosen on the order.' : 'The goods carry these into stock.'} />

            <div className='ux-stats pur-totals'>
                <Stat label='Amount' value={money(amount)} note={`${countOf(filled.length, 'product', 'products')}, ${figure(quantity)} units`} />
                {receiving ? <Stat label='Approved' value={money(approvedAmount)} note={`${countOf(ordered.length, 'product', 'products')} ordered`} /> : null}
                {admin ? <Stat label='Sales value' value={money(salesValue)} note="At today's selling prices" /> : null}
                {admin ? <Stat label='Projected profit' value={money(salesValue - amount)} tone={salesValue - amount < 0 ? 'bad' : ''} /> : null}
            </div>

            {beyond ? (
                <div className='ux-message'><Notice tone='warn' title='More than was approved' action={<Button small onClick={putBack}>Put back the approved lines</Button>}>The goods come to {money(amount)}, and {money(approvedAmount)} was approved{filled.some((line) => !orderedIds.has(line.productId)) ? ', with products that were not on the order' : ''}. Someone who approves purchases can receive it as it is.</Notice></div>
            ) : null}
            {half.length ? (
                <div className='ux-message'><Notice tone='warn' title={`${countOf(half.length, 'line needs', 'lines need')} both a quantity and an amount`} action={<Button small onClick={() => { setOnlyHalf(true); setOnlyFilled(false); setQuery('') }}>Show {half.length === 1 ? 'it' : 'them'}</Button>}>{half.slice(0, 4).map((line) => line.name).join(', ')}{half.length > 4 ? ` and ${half.length - 4} more` : ''}.</Notice></div>
            ) : null}
            {tried && (missing.length || future) ? (
                <div className='ux-message'><Notice tone='warn' title='Not ready yet'><span role='alert'>{missing.length ? `Choose ${missing.join(', ')}.` : 'Choose a date that is not in the future.'}</span></Notice></div>
            ) : null}

            {receiving && short.length ? (
                <div className='ux-message'><Notice title={`${countOf(short.length, 'product is', 'products are')} not all here`}>
                    <Check label='Keep the rest on order' note={keepRest ? `What did not come moves to an order numbered after ${record.orderRoot || record.documentNo || 'this one'}, to be received when it arrives.` : 'This purchase ends with what came in. Nothing more is expected.'} checked={keepRest} disabled={busy} onChange={(event) => setKeepRest(event.target.checked)} />
                </Notice></div>
            ) : null}
            {twoSteps || (receiving && vatOn) ? (
                <div className='ux-message'><Notice title={twoSteps ? 'The cost is expected until the invoice comes' : "The vendor's invoice"}>
                    {twoSteps ? 'The goods go into stock at the amounts below. Nothing is owed yet.' : 'A vendor bill is posted with the goods, so the VAT on them can be claimed back.'}
                    {twoSteps && steps.may?.both ? <Check label='The invoice came with the goods' note='Record it now, in the same step.' checked={invoice.now} disabled={busy} onChange={(event) => setInvoice((was) => ({ ...was, now: event.target.checked }))} /> : null}
                    {invoicing ? (
                        <div className='pur-fields'>
                            <Field label="Number on the vendor's invoice" hint={twoSteps ? undefined : 'The tax office asks for it on a claim.'}><input value={invoice.vendorInvoiceNo} maxLength={60} disabled={busy} onChange={(event) => { const { value } = event.target; setInvoice((was) => ({ ...was, vendorInvoiceNo: value })) }} /></Field>
                            <Field label='Invoice date'><input type='date' value={invoice.invoiceDate} max={today()} disabled={busy} onChange={(event) => { const { value } = event.target; setInvoice((was) => ({ ...was, invoiceDate: value })) }} /></Field>
                        </div>
                    ) : null}
                </Notice></div>
            ) : null}

            <div className='ux-toolbar'>
                <SearchBox label='Search products by name or ID' value={query} onChange={(event) => setQuery(event.target.value)} />
                <Check label='Only lines filled in' checked={onlyFilled} onChange={(event) => { setOnlyFilled(event.target.checked); setOnlyHalf(false) }} />
                {onlyHalf ? <Button variant='quiet' onClick={() => setOnlyHalf(false)}>Show every line</Button> : null}
                {receiving && approver && !more ? <Button onClick={addOthers}>Add products not on the order</Button> : null}
                <span className='ux-count' role='status'>{countOf(shown.length, 'product', 'products')}</span>
            </div>
            <div className='ux-card'>
                {!lines.length ? <Empty title='No products to buy'>{fields.itemCategory ? 'This category has no stocked goods. Choose another category, or add products in Inventory.' : 'There are no stocked goods yet. Add products in Inventory first.'}</Empty>
                    : !shown.length ? <Empty title='Nothing matches'>Try another word, or untick Only lines filled in.</Empty> : (
                        <Paged rows={shown} label='products' resetKey={`${query}|${onlyFilled}|${onlyHalf}|${fields.itemCategory}`}>{(page) => (
                            <table className='ux-table pur-lines'>
                                <thead>
                                    <tr>
                                        <th>Product</th><th>ID</th>{seesStock ? <th className='is-number'>In stock</th> : null}<th>Quantity</th><th>Unit</th><th className='is-number'>Base units</th><th>Amount</th>{receiving && tracksExpiry ? <><th>Expires</th><th>Batch</th></> : null}{admin ? <th className='is-number'>Sales value</th> : null}
                                    </tr>
                                </thead>
                                <tbody>
                                    {page.map((line) => {
                                        const product = products.find((entry) => entry.i_d === line.productId)
                                        return (
                                            <tr key={line.productId} className={half.some((entry) => entry.productId === line.productId) ? 'is-warn' : undefined}>
                                                <td data-label='Product'>{line.name}</td>
                                                <td data-label='ID' className='ux-id'>{line.productId}</td>
                                                {seesStock ? <td data-label='In stock' className='is-number'>{stockOf(line.productId) === undefined ? '-' : inUnit(stockOf(line.productId), line.purchaseUom, uoms)}</td> : null}
                                                <td data-label='Quantity'><input className='ux-input pur-qty' type='number' min='0' step='any' inputMode='decimal' aria-label={`Quantity of ${line.name}`} value={twoDp(line.quantity)} disabled={busy} onChange={(event) => change(line.productId, 'quantity', event.target.value)} /></td>
                                                <td data-label='Unit'>{unitName(line.purchaseUom)}</td>
                                                <td data-label='Base units' className='is-number'>{figure(line.baseQuantity)}</td>
                                                <td data-label='Amount'><input className='ux-input pur-amount' type='number' min='0' step='any' inputMode='decimal' aria-label={`Amount for ${line.name}`} value={twoDp(line.totalCost)} disabled={busy || !Number(line.quantity)} onChange={(event) => change(line.productId, 'totalCost', event.target.value)} /></td>
                                                {receiving && tracksExpiry ? <><td data-label='Expires'><input className='ux-input pur-date' type='date' min={date} aria-label={`Expiry of ${line.name}`} value={line.expiryDate || ''} disabled={busy || !Number(line.quantity)} onChange={(event) => change(line.productId, 'expiryDate', event.target.value)} /></td><td data-label='Batch'><input className='ux-input pur-batch' maxLength={60} aria-label={`Batch of ${line.name}`} value={line.batchNo || ''} disabled={busy || !Number(line.quantity)} onChange={(event) => change(line.productId, 'batchNo', event.target.value)} /></td></> : null}
                                                {admin ? <td data-label='Sales value' className='is-number'>{money((Number(product?.salesPrice) || 0) * (Number(line.baseQuantity) || 0))}</td> : null}
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}</Paged>
                    )}
            </div>
        </SlideOver>
    )
}

export default PurchaseForm
