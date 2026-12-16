import { useEffect, useMemo, useState } from 'react'
import { Button, Field, Notice, SlideOver } from '../Shared/ui/kit'
import { DOCS, blankLine, formLine, inUse, lineAmount, linesTotal, money, nameOf, today, usedLines } from './partnerFields'

const KINDS = ['quote', 'order', 'invoice']
const WHAT = {
    quote: 'Prices offered to a customer. Nothing is posted until it becomes an order and then an invoice.',
    order: 'What the customer has agreed to buy. Ship the goods and invoice it from the order.',
    invoice: 'Posted to the accounts as soon as it is saved, and cannot be changed afterwards.',
}

const addDays = (day, days) => new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10)

/**
 * A quote, sales order or invoice. Made from an earlier document (an order
 * from a quote, an invoice from an order) it takes that document's customer,
 * and an invoice from an order bills exactly what was ordered, because the
 * server uses the order's own lines.
 */
const SalesDocForm = ({
    type: firstType = 'quote', doc = null, source = null, customerId: firstCustomer = '', madeId = '', customers, products, places, accounts, minDate = '', busy, problem,
    onSave, onAddCustomer, onClose,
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
    const [tried, setTried] = useState(false)
    // A customer added from this form is chosen on it straight away.
    useEffect(() => { if (madeId) setCustomerId(madeId) }, [madeId])

    const choosable = customers.filter((customer) => inUse(customer) || customer._id === customerId)
    const customer = customers.find((entry) => entry._id === customerId)
    const terms = Number(customer?.paymentTermsDays ?? 30)
    const sellers = places.map((place) => place.name)
    const byId = useMemo(() => new Map(products.map((product) => [product.i_d, product])), [products])
    const filled = usedLines(lines)
    const total = linesTotal(filled)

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

    const setLine = (at, changes) => setLines((was) => was.map((line, index) => (index === at ? { ...line, ...changes } : line)))
    const pickProduct = (at, id) => {
        const product = byId.get(id)
        setLine(at, product
            ? { productId: id, description: product.name || '', unitPrice: lines[at].unitPrice || String(product.salesPrice ?? ''), location: lines[at].location || (sellers.length === 1 ? sellers[0] : '') }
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
            lines: filled.map((line) => ({
                productId: line.productId,
                location: line.productId ? line.location : '',
                description: String(line.description).trim(),
                quantity: Number(line.quantity),
                unitPrice: Number(line.unitPrice) || 0,
                discount: Number(line.discount) || 0,
                tax: Number(line.tax) || 0,
                ...(line.account ? { revenueAccount: Number(line.account) } : {}),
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
            <div className='bpx-lines'>
                {lines.map((line, index) => {
                    const wrong = tried && filled.includes(line) ? lineProblem(line) : ''
                    const product = byId.get(line.productId)
                    const locked = busy || fromOrder
                    return (
                        <fieldset className='bpx-line' key={index} disabled={locked}>
                            <legend>Line {index + 1}{lineAmount(line) ? `, ${money(lineAmount(line))}` : ''}</legend>
                            <Field label='Product' hint='Optional. Leave it empty for a service or a charge.'>
                                <select value={line.productId} onChange={(event) => pickProduct(index, event.target.value)}>
                                    <option value=''>No product</option>
                                    {products.map((entry) => <option key={entry.i_d} value={entry.i_d}>{nameOf(entry.name, entry.i_d)}</option>)}
                                    {line.productId && !product ? <option value={line.productId}>{line.productId} (not in Products)</option> : null}
                                </select>
                            </Field>
                            {line.productId ? (
                                <Field label='Sold from' hint={!sellers.length ? 'No location makes sales.' : 'Only places that make sales are offered.'}>
                                    <select value={line.location} onChange={(event) => setLine(index, { location: event.target.value })}>
                                        <option value=''>Choose a location</option>
                                        {sellers.map((name) => <option key={name} value={name}>{name}</option>)}
                                        {line.location && !sellers.includes(line.location) ? <option value={line.location}>{line.location} (no longer makes sales)</option> : null}
                                    </select>
                                </Field>
                            ) : null}
                            <Field label='Description' wide>
                                <input value={line.description} maxLength={200} onChange={(event) => setLine(index, { description: event.target.value })} />
                            </Field>
                            <Field label='Quantity'><input type='number' min='0' step='any' inputMode='decimal' value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} /></Field>
                            <Field label='Unit price'><input type='number' min='0' step='any' inputMode='decimal' value={line.unitPrice} onChange={(event) => setLine(index, { unitPrice: event.target.value })} /></Field>
                            <Field label='Discount' hint='An amount off the line.'><input type='number' min='0' step='any' inputMode='decimal' value={line.discount} onChange={(event) => setLine(index, { discount: event.target.value })} /></Field>
                            <Field label='Tax' hint='An amount added to the line.'><input type='number' min='0' step='any' inputMode='decimal' value={line.tax} onChange={(event) => setLine(index, { tax: event.target.value })} /></Field>
                            <Field label='Income account' hint='Left as it is, Settings, Accounting Links decides.'>
                                <select value={line.account} onChange={(event) => setLine(index, { account: event.target.value })}>
                                    <option value=''>From Accounting Links</option>
                                    {accounts.map((account) => <option key={account['g/l code']} value={String(account['g/l code'])}>{account['g/l code']} {account.name}</option>)}
                                </select>
                            </Field>
                            {wrong ? <p className='bpx-error' role='alert'>{wrong}</p> : null}
                            {lines.length > 1 && !fromOrder ? <Button variant='quiet' small disabled={busy} onClick={() => setLines((was) => was.filter((_, at) => at !== index))}>Remove line {index + 1}</Button> : null}
                        </fieldset>
                    )
                })}
            </div>
            {!fromOrder ? <div className='bpx-more'><Button small disabled={busy || lines.length >= 200} onClick={() => setLines((was) => [...was, blankLine()])}>Add a line</Button></div> : null}

            <div className='bpx-fields'>
                <Field label='Notes' wide hint='Printed at the foot of the document.'>
                    <textarea rows={3} value={notes} maxLength={1000} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
                </Field>
            </div>
        </SlideOver>
    )
}

export default SalesDocForm
