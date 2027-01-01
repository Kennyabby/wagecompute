import { useEffect, useMemo, useState } from 'react'
import { Button, Field, Notice, SlideOver, TableRoom } from '../Shared/ui/kit'
import { DOCS, blankLine, formLine, inUse, lineAmount, linesTotal, money, nameOf, today, usedLines } from './partnerFields'
import { VAT_SHORT } from '../../Resources/vatRules'
import { CostLinePicker, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'
import { VatFigures, VatSelect, lineVat, useVat, vatTotals, vatWords } from '../Shared/vat'

const KINDS = ['quote', 'order', 'invoice']
const WHAT = {
    quote: 'Prices offered to a customer. Nothing is posted until it becomes an order and then an invoice.',
    order: 'What the customer has agreed to buy. Ship the goods and invoice it from the order.',
    invoice: 'Posted to the accounts as soon as it is saved, and cannot be changed afterwards.',
}

const addDays = (day, days) => new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10)

/** A line's VAT. A product says its own; a line without one may be given a choice. */
export const VatCell = ({ line, vat, usual, disabled, at, onChange }) => (
    <span className='bpx-vat'>
        {line.productId ? null : <VatSelect bare ariaLabel={`VAT, line ${at + 1}`} value={line.vatType} first={`Usual: ${VAT_SHORT[usual]}`} disabled={disabled} onChange={onChange} />}
        <span className='bpx-list-price'>{vatWords(vat)}{vat.tax ? `: ${money(vat.tax)}` : ''}</span>
    </span>
)

/**
 * A quote, sales order or invoice. Made from an earlier document (an order
 * from a quote, an invoice from an order) it takes that document's customer,
 * and an invoice from an order bills exactly what was ordered, because the
 * server uses the order's own lines.
 *
 * With Price lists in the workspace, onQuote asks the server for this
 * customer's list prices. A product just picked takes its list price until
 * someone types a price. A price below the list needs Override prices and a
 * reason; below the floor a quote or order waits for pricing approval and an
 * invoice is refused. The server checks all of it again on save.
 */
const SalesDocForm = ({
    type: firstType = 'quote', doc = null, source = null, customerId: firstCustomer = '', madeId = '', customers, products, places, accounts, minDate = '', busy, problem,
    onSave, onAddCustomer, onClose, onQuote,
}) => {
    const editing = !!doc
    const fromOrder = source?.kind === 'order'
    const [type, setType] = useState(doc?.type || firstType)
    const start = doc || source?.doc || null
    const [customerId, setCustomerId] = useState(start?.customerId || firstCustomer)
    const [postingDate, setPostingDate] = useState(editing ? doc.postingDate || today() : today())
    const [dueDate, setDueDate] = useState(editing ? doc.dueDate || '' : '')
    const [lines, setLines] = useState(() => (start?.lines?.length ? start.lines.map(formLine) : [blankLine()]))
    const [notes, setNotes] = useState(start?.notes || '')
    const [priceReason, setPriceReason] = useState(start?.priceReason || '')
    // productId -> { price, listNo, floor } for this customer, date and quantity.
    const [quoted, setQuoted] = useState({ active: false, byLine: [] })
    const [tried, setTried] = useState(false)
    const costs = useCostLines()
    // A customer added from this form is chosen on it straight away.
    useEffect(() => { if (madeId) setCustomerId(madeId) }, [madeId])

    const choosable = customers.filter((customer) => inUse(customer) || customer._id === customerId)
    const customer = customers.find((entry) => entry._id === customerId)
    const terms = Number(customer?.paymentTermsDays ?? 30)
    const sellers = places.map((place) => place.name)
    const byId = useMemo(() => new Map(products.map((product) => [product.i_d, product])), [products])
    const filled = usedLines(lines)
    // With VAT on, each line's VAT follows its product and the customer, and
    // the server works it out again from the same rules.
    const { settings: vatSettings, runs } = useVat()
    const vatOn = runs(postingDate)
    const vatOf = (line) => lineVat({ line, product: byId.get(line.productId), partner: customer, area: 'invoices', settings: vatSettings })
    const vat = vatOn && filled.length ? vatTotals(filled.map(vatOf)) : null
    const total = vat ? vat.gross : linesTotal(filled)

    const lineProblem = (line) => {
        if (line.productId && !line.location) return 'Choose where it is sold from.'
        if (line.productId && !byId.has(line.productId)) return 'This product is no longer in Products. Choose another.'
        if (!line.productId && !String(line.description).trim()) return 'Say what it is for.'
        if (!(Number(line.quantity) > 0)) return 'The quantity has to be more than 0.'
        if ([line.unitPrice, line.discount, line.tax].some((value) => Number(value) < 0)) return 'Amounts cannot be negative.'
        if ((Number(line.discount) || 0) > (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) return 'The discount is more than the line is worth.'
        return ''
    }
    const future = postingDate > addDays(today(), 1)
    const early = !!minDate && postingDate < minDate
    const dueEarly = !!dueDate && dueDate < postingDate
    const problems = [
        !customerId && 'Choose the customer.',
        !filled.length && 'Add at least one line.',
        filled.some(lineProblem) && 'One of the lines needs a fix, shown under it.',
        filled.length && total <= 0 && 'The lines come to nothing. Enter a price on at least one line.',
        future && 'A date that far ahead cannot be used.',
        early && 'Without backlog access only today can be used.',
        dueEarly && 'The due date cannot be before the document date.',
    ].filter(Boolean)

    // Asked again a moment after the customer, date or a line's product,
    // quantity or place changes, so typing a quantity does not ask per key.
    const quoteKey = JSON.stringify([customerId, postingDate, lines.map((line) => [line.productId, line.quantity, line.location])])
    useEffect(() => {
        if (!onQuote || fromOrder) return undefined
        const asked = lines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity) || 1, location: line.location }))
        if (!asked.some((line) => line.productId)) { setQuoted({ active: false, byLine: [] }); return undefined }
        let current = true
        const timer = setTimeout(async () => {
            const resp = await onQuote({ customerId, postingDate, lines: asked }).catch(() => null)
            if (!current || !resp?.ok || !resp.active) { if (current) setQuoted({ active: false, byLine: [] }); return }
            const byLine = resp.prices || []
            setQuoted({ active: true, byLine })
            setLines((was) => was.map((line, at) => {
                if (!(line.autoPrice && byLine[at] && byLine[at].productId === line.productId)) return line
                // A promotion's discount fills the line's discount, unless
                // someone typed their own there.
                const promo = Number(byLine[at].promoDiscount || 0)
                const ownDiscount = !line.autoDiscount && Number(line.discount) > 0
                return { ...line, unitPrice: String(byLine[at].price), ...(ownDiscount ? {} : { discount: promo > 0 ? String(promo) : '', autoDiscount: promo > 0 }) }
            }))
        }, 350)
        return () => { current = false; clearTimeout(timer) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [quoteKey])
    const listOf = (at) => (quoted.active && quoted.byLine[at] && quoted.byLine[at].productId === lines[at]?.productId ? quoted.byLine[at] : null)
    const belowList = lines.some((line, at) => { const listed = listOf(at); return listed && Number(line.unitPrice) < listed.price - 0.005 })

    const setLine = (at, changes) => setLines((was) => was.map((line, index) => (index === at ? { ...line, ...changes } : line)))
    const pickProduct = (at, id) => {
        const product = byId.get(id)
        setLine(at, product
            ? { productId: id, description: product.name || '', autoPrice: !lines[at].unitPrice || lines[at].autoPrice, unitPrice: lines[at].autoPrice ? String(product.salesPrice ?? '') : lines[at].unitPrice || String(product.salesPrice ?? ''), location: lines[at].location || (sellers.length === 1 ? sellers[0] : '') }
            : { productId: '', location: '' })
    }

    const submit = () => {
        setTried(true)
        if (problems.length || busy) return
        onSave(type, {
            ...(editing ? { _id: doc._id } : {}),
            ...(source?.kind === 'quote' ? { sourceQuoteNo: source.doc.quoteNo } : {}),
            ...(fromOrder ? { sourceOrderNo: source.doc.orderNo } : {}),
            customerId,
            postingDate,
            ...(dueDate ? { dueDate } : {}),
            notes: notes.trim(),
            ...(belowList && priceReason.trim() ? { priceReason: priceReason.trim() } : {}),
            lines: filled.map((line) => ({
                productId: line.productId,
                location: line.productId ? line.location : '',
                description: String(line.description).trim(),
                quantity: Number(line.quantity),
                unitPrice: Number(line.unitPrice) || 0,
                discount: Number(line.discount) || 0,
                ...(vatOn ? (line.vatType && !line.productId ? { vatType: line.vatType, vatCode: line.vatCode } : {}) : { tax: Number(line.tax) || 0 }),
                ...(line.account ? { revenueAccount: Number(line.account) } : {}),
                ...(line.costLines.length ? { costLines: line.costLines } : {}),
            })),
        })
    }

    const label = DOCS[type].label.toLowerCase()
    const title = editing ? `Change ${doc[DOCS[type].field]}` : source ? `${DOCS[type].label} from ${source.doc[DOCS[source.kind].field]}` : `New ${label}`
    return (
        <SlideOver
            wide
            className='bpx-form'
            title={title}
            subtitle={WHAT[type]}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <span className='bpx-total'>Total <strong>{money(total)}</strong></span>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : type === 'invoice' ? 'Post invoice' : editing ? 'Save changes' : `Save ${label}`}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Before it can be saved'>{problems.map((text) => <span key={text} className='bpx-line-note' role='alert'>{text}</span>)}</Notice></div> : null}
            {!places.length && filled.some((line) => line.productId) ? <div className='ux-message'><Notice tone='warn' title='No place makes sales'>Turn on Sales can be made here for a location in Settings, General Config, Warehouses, or remove the products and describe the lines instead.</Notice></div> : null}

            <div className='bpx-fields'>
                {!editing && !source ? (
                    <Field label='Document' hint='Quotes and orders can be changed until they move on. Invoices cannot.'>
                        <select value={type} disabled={busy} onChange={(event) => setType(event.target.value)}>
                            {KINDS.map((key) => <option key={key} value={key}>{DOCS[key].label}</option>)}
                        </select>
                    </Field>
                ) : null}
                <Field label='Customer' hint={source ? `From ${source.doc[DOCS[source.kind].field]}.` : !choosable.length ? 'There are no customers yet. Add one first.' : customer ? `Pays within ${terms} ${terms === 1 ? 'day' : 'days'}.` : undefined}>
                    <select value={customerId} disabled={busy || !!source} onChange={(event) => setCustomerId(event.target.value)}>
                        <option value=''>Choose a customer</option>
                        {choosable.map((entry) => <option key={entry._id} value={entry._id}>{nameOf(entry.name, entry.customerNo)}{inUse(entry) ? '' : ', no longer used'}</option>)}
                        {customerId && !customer ? <option value={customerId}>{nameOf(start?.customerName, start?.customerNo)} (no longer registered)</option> : null}
                    </select>
                </Field>
                <Field label='Date' hint={future ? 'A date that far ahead cannot be used.' : early ? 'Without backlog access only today can be used.' : undefined}>
                    <input type='date' value={postingDate} min={minDate || undefined} disabled={busy} onChange={(event) => setPostingDate(event.target.value)} />
                </Field>
                <Field label='Due date' hint={dueEarly ? 'It cannot be before the document date.' : dueDate ? 'Clear it to follow the customer\'s payment terms.' : `Left empty, it is ${terms} ${terms === 1 ? 'day' : 'days'} after the date${postingDate ? `, ${addDays(postingDate, terms)}` : ''}.`}>
                    <input type='date' value={dueDate} min={postingDate || undefined} disabled={busy} onChange={(event) => setDueDate(event.target.value)} />
                </Field>
            </div>
            {!source && !editing && onAddCustomer ? <div className='bpx-more'><Button small disabled={busy} onClick={onAddCustomer}>New customer</Button></div> : null}

            <h3 className='bpx-heading'>Lines</h3>
            {fromOrder ? <p className='ux-note bpx-note'>An invoice bills what was ordered, so these lines come from {source.doc.orderNo} and cannot be changed here. Change the order first if they are wrong.</p> : null}
<p className='ux-note bpx-note'>{vatOn ? 'Discount is an amount taken off the line. VAT follows each product and the customer; a line with no product can say its own.' : 'Discount is an amount taken off the line and tax an amount added to it.'} An account left on Accounting Links follows Settings.</p>
            <div className='ux-card bpx-rows'>
                <TableRoom>
                    <table className='ux-table bpx-grid'>
                        <thead><tr><th>#</th><th>Product</th><th>Sold from</th><th>Description</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>{vatOn ? 'VAT' : 'Tax'}</th><th>Income account</th>{costs.on ? <th>Cost lines</th> : null}<th className='is-number'>Amount</th><th aria-label='Remove' /></tr></thead>
                        <tbody>{lines.map((line, index) => {
                            const wrong = tried && filled.includes(line) ? lineProblem(line) : ''
                            const product = byId.get(line.productId)
                            const locked = busy || fromOrder
                            return [
                                <tr key={index} className={wrong ? 'is-warn' : undefined}>
                                    <td className='ux-id'>{index + 1}</td>
                                    <td>
                                        <select className='bpx-product' aria-label={`Product, line ${index + 1}`} disabled={locked} value={line.productId} onChange={(event) => pickProduct(index, event.target.value)}>
                                            <option value=''>No product</option>
                                            {products.map((entry) => <option key={entry.i_d} value={entry.i_d}>{nameOf(entry.name, entry.i_d)}</option>)}
                                            {line.productId && !product ? <option value={line.productId}>{line.productId} (not in Products)</option> : null}
                                        </select>
                                    </td>
                                    <td>{line.productId ? (
                                        <select className='bpx-place' aria-label={`Sold from, line ${index + 1}`} disabled={locked} value={line.location} onChange={(event) => setLine(index, { location: event.target.value })}>
                                            <option value=''>Choose</option>
                                            {sellers.map((name) => <option key={name} value={name}>{name}</option>)}
                                            {line.location && !sellers.includes(line.location) ? <option value={line.location}>{line.location} (no longer makes sales)</option> : null}
                                        </select>
                                    ) : <span className='ux-muted'>No stock</span>}</td>
                                    <td><input className='ux-input bpx-desc' aria-label={`Description, line ${index + 1}`} disabled={locked} value={line.description} maxLength={200} onChange={(event) => setLine(index, { description: event.target.value })} /></td>
                                    <td><input disabled={locked} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Quantity, line ${index + 1}`} value={twoDp(line.quantity)} onChange={(event) => setLine(index, { quantity: event.target.value })} /></td>
                                    <td><input disabled={locked} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Unit price, line ${index + 1}`} value={twoDp(line.unitPrice)} onChange={(event) => setLine(index, { unitPrice: event.target.value, autoPrice: false })} />{(() => {
                                        const listed = listOf(index)
                                        if (!listed || fromOrder) return null
                                        const price = Number(line.unitPrice)
                                        const under = price < listed.price - 0.005
                                        const floor = Number(listed.floor || 0)
                                        return <span className={`bpx-list-price${under ? ' is-under' : ''}`}>{`${listed.listNo ? `List ${money(listed.price)}, ${listed.listNo}` : `Price ${money(listed.price)}`}${under ? (floor > 0 && price < floor - 0.005 ? '. Below the floor' : '. Below the list') : ''}`}</span>
                                    })()}</td>
                                    <td><input disabled={locked} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Discount, line ${index + 1}`} value={twoDp(line.discount)} onChange={(event) => setLine(index, { discount: event.target.value, autoDiscount: false })} />{line.autoDiscount && listOf(index)?.promoNo && !fromOrder ? <span className='bpx-list-price'>{`Promotion ${listOf(index).promoNo}`}</span> : null}</td>
                                    <td>{vatOn ? <VatCell line={line} vat={vatOf(line)} usual={vatSettings.areas.invoices} disabled={locked} at={index} onChange={(vatType) => setLine(index, { vatType })} /> : <input disabled={locked} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Tax, line ${index + 1}`} value={twoDp(line.tax)} onChange={(event) => setLine(index, { tax: event.target.value })} />}</td>
                                    <td>
                                        <select disabled={locked} className='bpx-account' aria-label={`Income account, line ${index + 1}`} value={line.account} onChange={(event) => setLine(index, { account: event.target.value })}>
                                            <option value=''>From Accounting Links</option>
                                            {accounts.map((account) => <option key={account['g/l code']} value={String(account['g/l code'])}>{account['g/l code']} {account.name}</option>)}
                                        </select>
                                    </td>
                                    {costs.on ? <td><CostLinePicker cell costs={costs} value={line.costLines} onChange={(costLines) => setLine(index, { costLines })} disabled={locked} label={`line ${index + 1}`} /></td> : null}
                                    <td className='is-number'>{money(vatOn ? vatOf(line).gross : lineAmount(line))}</td>
                                    <td>{lines.length > 1 && !fromOrder ? <Button variant='quiet' small disabled={busy} onClick={() => setLines((was) => was.filter((_, at) => at !== index))}>Remove</Button> : null}</td>
                                </tr>,
                                wrong ? <tr key={`${index}-wrong`} className='bpx-row-problem'><td colSpan={costs.on ? 12 : 11}><p className='bpx-error' role='alert'>Line {index + 1}: {wrong}</p></td></tr> : null,
                            ]
                        })}</tbody>
                    </table>
                </TableRoom>
            </div>
            {!fromOrder ? <div className='bpx-more'><Button small disabled={busy || lines.length >= 200} onClick={() => setLines((was) => [...was, { ...blankLine(), costLines: was[was.length - 1]?.costLines || [] }])}>Add a line</Button></div> : null}

            {vat ? <VatFigures vat={vat} className='bpx-facts' /> : null}
            {belowList && !fromOrder ? (
                <div className='ux-message'>
                    <Notice tone='warn' title='Priced below the price list'>
                        Saving needs Override prices. A price below the floor makes a quote or order wait for pricing approval, and an invoice below the floor is refused.
                    </Notice>
                </div>
            ) : null}
            <div className='bpx-fields'>
                {belowList && !fromOrder ? (
                    <Field label='Why the lower price' wide hint='Shown to whoever approves it.'>
                        <textarea rows={2} value={priceReason} maxLength={500} disabled={busy} onChange={(event) => setPriceReason(event.target.value)} />
                    </Field>
                ) : null}
                <Field label='Notes' wide hint='Printed at the foot of the document.'>
                    <textarea rows={3} value={notes} maxLength={1000} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
                </Field>
            </div>
        </SlideOver>
    )
}

export default SalesDocForm
