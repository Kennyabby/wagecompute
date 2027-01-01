import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Check, Empty, Field, LoadFailed, Loading, Notice, SlideOver, Stat, TableRoom } from '../Shared/ui/kit'
import { VatSelect } from '../Shared/vat'
import { twoDp } from '../../Resources/twoDp'
import { figure, money, round2, today } from './purchaseFields'

const newKey = () => `pi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const NO_CHARGE = { description: '', amount: '', expenseAccount: '', vatType: '' }

/**
 * A vendor's invoice for goods already received. The quantities and amounts
 * start as they were expected and are changed to what the paper says. The
 * server works out the VAT, what is owed and where a difference goes
 * (wageserver Purchase/purchaseSteps.js); this shows its answer.
 */
const PurchaseInvoice = ({ record, ask, vatOn, minDate = '', busy, problem, onPost, onClose }) => {
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [lines, setLines] = useState({})
    const [also, setAlso] = useState([])
    const [others, setOthers] = useState([])
    const [facts, setFacts] = useState({ vendorInvoiceNo: '', invoiceDate: today(), postingDate: today(), dueDate: '', notes: '', reason: '' })
    const [seen, setSeen] = useState(null)
    const [wrong, setWrong] = useState('')
    const [tried, setTried] = useState(false)
    const [key] = useState(newKey)
    const turn = useRef(0)

    const load = async () => {
        setFailed('')
        const resp = await ask('purchase/steps/waiting', { purchase: record.createdAt })
        if (!resp?.ok) { setFailed(resp?.mess || 'The goods waiting for an invoice could not be loaded. Check the connection and try again.'); return }
        setData(resp)
        setLines(Object.fromEntries(resp.purchases.flatMap((purchase) => purchase.lines).map((line) => [line.id, { quantity: String(line.quantity), amount: String(line.amount) }])))
    }
    useEffect(() => { load() }, [record.createdAt]) // eslint-disable-line react-hooks/exhaustive-deps

    const purchases = data?.purchases || []
    const mine = purchases.find((purchase) => purchase.ref === record.createdAt)
    const more = purchases.filter((purchase) => purchase.ref !== record.createdAt)
    const chosen = [mine, ...more.filter((purchase) => also.includes(purchase.ref))].filter(Boolean)
    const rows = chosen.flatMap((purchase) => purchase.lines.map((line) => ({ ...line, purchaseNo: purchase.documentNo })))
    const charged = others.filter((other) => other.description.trim() || Number(other.amount))
    const body = {
        ...facts, key,
        lines: rows.map((line) => ({ id: line.id, quantity: Number(lines[line.id]?.quantity) || 0, amount: round2(lines[line.id]?.amount) })).filter((line) => line.quantity > 0),
        others: charged.map((other) => ({ ...other, amount: round2(other.amount) })),
    }
    const figures = JSON.stringify([body.lines, body.others, facts.postingDate])
    // Worked out by the server a moment after typing stops.
    useEffect(() => {
        if (!data || !body.lines.length || body.others.some((other) => !other.description.trim() || !(other.amount > 0))) { setSeen(null); setWrong(''); return undefined }
        const mineTurn = turn.current + 1
        turn.current = mineTurn
        const timer = setTimeout(async () => {
            const resp = await ask('purchase/steps/check', body)
            if (turn.current !== mineTurn) return
            setSeen(resp?.ok ? resp : null)
            setWrong(resp?.ok ? '' : resp?.mess || 'The invoice could not be worked out. Check the connection.')
        }, 500)
        return () => clearTimeout(timer)
    }, [figures, !!data]) // eslint-disable-line react-hooks/exhaustive-deps

    const needsReason = !!seen?.match && !seen.match.matched
    const why = useMemo(() => (needsReason ? [...seen.match.problems, ...seen.match.lines.flatMap((line) => line.problems.map((text) => `${line.name}: ${text}`))] : []), [needsReason, seen])
    const problems = [
        !facts.vendorInvoiceNo.trim() && "Enter the number on the vendor's invoice.",
        (!facts.invoiceDate || facts.invoiceDate > today()) && "Enter the date on the vendor's invoice. It cannot be in the future.",
        (facts.postingDate > today() || (!!minDate && facts.postingDate < minDate)) && 'Choose a posting date you may use.',
        !!facts.dueDate && facts.dueDate < facts.postingDate && 'The due date cannot be before the posting date.',
        !body.lines.length && 'Enter how many of the goods this invoice charges for.',
        rows.some((line) => Number(lines[line.id]?.quantity) > line.quantity + 0.005) && 'One of the quantities is more than is waiting for an invoice.',
        charged.some((other) => !other.description.trim() || !(Number(other.amount) > 0)) && 'Every other charge needs a description and an amount.',
        needsReason && !facts.reason.trim() && 'Say what explains the difference from the order.',
    ].filter(Boolean)
    const set = (name) => (event) => { const { value } = event.target; setFacts((was) => ({ ...was, [name]: value })) }
    const setLine = (line, name, value) => setLines((was) => {
        const next = { ...was[line.id], [name]: value }
        // The price follows the quantity until the amount itself is typed.
        if (name === 'quantity' && !was[line.id]?.typed) next.amount = value === '' ? '' : String(round2(Number(value) * (line.quantity ? line.amount / line.quantity : 0)))
        if (name === 'amount') next.typed = true
        return { ...was, [line.id]: next }
    })
    const setOther = (at, changes) => setOthers((was) => was.map((other, index) => (index === at ? { ...other, ...changes } : other)))
    const submit = () => { setTried(true); if (!problems.length && !wrong && !busy) onPost(body) }
    const difference = seen?.difference || 0
    const to = seen?.goesTo
    const places = to ? [[to.stock, 'goods still in stock'], [to.sales, 'cost of sales'], [to.making, 'production'], [to.loss, 'write-offs'], [to.counts, 'stock counts']].filter(([amount]) => Math.abs(amount) >= 0.005) : []

    return (
        <SlideOver
            wide
            className='pur-form pur-invoice'
            title={`Invoice from ${record.vendorName || record.purchaseVendor || 'the vendor'}`}
            subtitle={`For goods received on ${record.documentNo || 'this purchase'}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy || !data} onClick={submit}>{busy ? 'Posting...' : needsReason ? 'Send invoice for approval' : 'Post invoice'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'><span role='alert'>{problem}</span></Notice></div> : null}
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !data ? <Loading label='Loading the goods waiting for an invoice' rows={4} /> : !mine ? <Empty title='Everything on this purchase is invoiced' /> : (
                <>
                    {mine.own ? <div className='ux-message'><Notice tone='warn' title='You received these goods'>In this workspace someone else records the invoice, unless you may do both.</Notice></div> : null}
                    <div className='pur-fields'>
                        <Field label="Number on the vendor's invoice"><input value={facts.vendorInvoiceNo} maxLength={60} disabled={busy} onChange={set('vendorInvoiceNo')} /></Field>
                        <Field label='Invoice date'><input type='date' value={facts.invoiceDate} max={today()} disabled={busy} onChange={set('invoiceDate')} /></Field>
                        <Field label='Posting date' hint={vatOn ? 'The day it is owed from. Its VAT is claimed in this month.' : 'The day it is owed from.'}><input type='date' value={facts.postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={set('postingDate')} /></Field>
                        <Field label='Due date' hint="Left empty, it follows the vendor's terms."><input type='date' value={facts.dueDate} min={facts.postingDate} disabled={busy} onChange={set('dueDate')} /></Field>
                    </div>

                    <h3 className='pur-heading'>Goods on the invoice</h3>
                    <p className='ux-note'>Change the quantity if only part is invoiced now. The rest keeps waiting.{vatOn ? ' Amounts are as the vendor prices them, and VAT is worked out from each product.' : ''}</p>
                    <div className='ux-card'><TableRoom>
                        <table className='ux-table pur-lines'>
                            <thead><tr><th>Product</th><th>Purchase</th><th className='is-number'>Waiting</th><th>Invoiced now</th><th>Amount</th><th className='is-number'>Expected cost</th><th className='is-number'>Actual cost</th></tr></thead>
                            <tbody>
                                {rows.map((line) => {
                                    const worked = seen?.lines.find((entry) => entry.id === line.id)
                                    return (
                                        <tr key={line.id}>
                                            <td data-label='Product'>{line.name}<span className='pur-sub'>{line.productId}</span></td>
                                            <td data-label='Purchase' className='ux-id'>{line.purchaseNo}</td>
                                            <td data-label='Waiting' className='is-number'>{figure(line.quantity)} {line.uom}</td>
                                            <td data-label='Invoiced now'><input className='ux-input pur-qty' type='number' min='0' max={line.quantity} step='any' inputMode='decimal' aria-label={`Quantity of ${line.name} on the invoice`} value={twoDp(lines[line.id]?.quantity ?? '')} disabled={busy} onChange={(event) => setLine(line, 'quantity', event.target.value)} /></td>
                                            <td data-label='Amount'><input className='ux-input pur-amount' type='number' min='0' step='any' inputMode='decimal' aria-label={`Amount for ${line.name}`} value={twoDp(lines[line.id]?.amount ?? '')} disabled={busy || !Number(lines[line.id]?.quantity)} onChange={(event) => setLine(line, 'amount', event.target.value)} /></td>
                                            <td data-label='Expected cost' className='is-number'>{worked ? money(worked.expected) : '-'}</td>
                                            <td data-label='Actual cost' className='is-number'>{worked ? money(worked.actual) : '-'}{worked?.difference ? <span className='pur-sub'>{worked.difference > 0 ? '+' : ''}{money(worked.difference)}</span> : null}</td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </TableRoom></div>

                    {more.length ? (
                        <div className='pur-also'>
                            <h3 className='pur-heading'>Other goods from this vendor waiting for an invoice</h3>
                            {more.map((purchase) => <Check key={purchase.ref} label={`${purchase.documentNo}, ${purchase.lines.map((line) => line.name).slice(0, 3).join(', ')}${purchase.lines.length > 3 ? ' and more' : ''}`} note={purchase.own ? 'You received these, so someone else invoices them.' : 'Tick it if the same invoice charges for these too.'} disabled={busy || purchase.own} checked={also.includes(purchase.ref)} onChange={(event) => setAlso((was) => (event.target.checked ? [...was, purchase.ref] : was.filter((ref) => ref !== purchase.ref)))} />)}
                        </div>
                    ) : null}

                    <h3 className='pur-heading'>Services and other charges</h3>
                    <p className='ux-note'>Delivery, offloading or anything else on the invoice that is not goods. It goes to the account chosen.</p>
                    {others.map((other, index) => (
                        <div className='pur-fields' key={index}>
                            <Field label='What for'><input value={other.description} maxLength={200} disabled={busy} onChange={(event) => setOther(index, { description: event.target.value })} /></Field>
                            <Field label='Amount'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(other.amount)} disabled={busy} onChange={(event) => setOther(index, { amount: event.target.value })} /></Field>
                            <Field label='Account'>
                                <select value={other.expenseAccount} disabled={busy} onChange={(event) => setOther(index, { expenseAccount: event.target.value })}>
                                    <option value=''>The usual account for bills</option>
                                    {(data.accounts || []).map((account) => <option key={account.code} value={account.code}>{account.name} ({account.code})</option>)}
                                </select>
                            </Field>
                            {vatOn ? <VatSelect value={other.vatType} first='As the account is set' disabled={busy} onChange={(vatType) => setOther(index, { vatType })} /> : null}
                            <div className='pur-more'><Button small disabled={busy} onClick={() => setOthers((was) => was.filter((_, at) => at !== index))}>Remove this charge</Button></div>
                        </div>
                    ))}
                    <div className='pur-more'><Button small disabled={busy} onClick={() => setOthers((was) => [...was, NO_CHARGE])}>Add a charge</Button></div>

                    {wrong ? <div className='ux-message'><Notice tone='warn' title='This invoice cannot be posted as it is'><span role='alert'>{wrong}</span></Notice></div> : null}
                    {seen ? (
                        <>
                            <div className='ux-stats pur-totals'>
                                <Stat label='Owed on this invoice' value={money(seen.total)} note={seen.vat?.withheld ? `${money(seen.vat.withheld)} VAT is kept back for the tax office` : undefined} />
                                {seen.vat ? <Stat label='VAT in it' value={money(seen.vat.tax)} note={`${money(seen.vat.claimed)} claimed back`} /> : null}
                                <Stat label='Expected cost' value={money(seen.expected)} />
                                <Stat label='Actual cost' value={money(seen.actual)} tone={difference > 0 ? 'warn' : ''} note={difference ? `${money(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than expected` : 'As expected'} />
                            </div>
                            {places.length ? <p className='ux-note'>The difference goes to {places.map(([amount, words]) => `${words} (${money(amount)})`).join(', ')}, each on the day of its own record.</p> : null}
                        </>
                    ) : null}
                    {needsReason ? (
                        <div className='ux-message'><Notice tone='warn' title='It does not match the order'>
                            {why.slice(0, 6).join('. ')}.
                            <Field label='What explains it' wide><textarea rows={2} maxLength={500} value={facts.reason} disabled={busy} onChange={set('reason')} /></Field>
                        </Notice></div>
                    ) : null}
                    <Field label='Notes' wide hint='Optional.'><input value={facts.notes} maxLength={1000} disabled={busy} onChange={set('notes')} /></Field>
                    {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Not ready yet'><span role='alert'>{problems.join(' ')}</span></Notice></div> : null}
                </>
            )}
        </SlideOver>
    )
}

export default PurchaseInvoice
