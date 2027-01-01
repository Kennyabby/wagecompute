import { useEffect, useState } from 'react'
import { Button, Field, Notice, SlideOver, TableRoom } from '../Shared/ui/kit'
import { blankLine, inUse, lineAmount, linesTotal, money, nameOf, today, usedLines } from './partnerFields'
import { CostLinePicker, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'
import { VatFigures, lineVat, useVat, vatTotals } from '../Shared/vat'
import { VatCell } from './SalesDocForm'

const addDays = (day, days) => new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10)

/**
 * A bill from a vendor for something other than stock: rent, repairs, a
 * service. Stock bought comes in through Purchases, which also moves it into
 * a warehouse. A bill is posted to the accounts when it is saved, so it
 * cannot be changed afterwards.
 */
const BillForm = ({ vendors, vendorId: firstVendor = '', madeId = '', accounts, minDate = '', busy, problem, onSave, onAddVendor, onClose }) => {
    const [vendorId, setVendorId] = useState(firstVendor)
    const [vendorInvoiceNo, setVendorInvoiceNo] = useState('')
    const [postingDate, setPostingDate] = useState(today())
    const [dueDate, setDueDate] = useState('')
    const [lines, setLines] = useState([blankLine()])
    const [notes, setNotes] = useState('')
    const [tried, setTried] = useState(false)
    const costs = useCostLines()
    // A vendor added from this form is chosen on it straight away.
    useEffect(() => { if (madeId) setVendorId(madeId) }, [madeId])

    const choosable = vendors.filter(inUse)
    const vendor = vendors.find((entry) => entry._id === vendorId)
    const terms = Number(vendor?.paymentTermsDays ?? 30)
    const filled = usedLines(lines)
    const { settings: vatSettings, runs, accountVat } = useVat()
    const vatOn = runs(postingDate)
    const vatOf = (line) => lineVat({ line, account: accountVat({ code: line.account }), partner: vendor, area: 'bills', side: 'purchase', settings: vatSettings })
    const vat = vatOn && filled.length ? vatTotals(filled.map(vatOf)) : null
    const total = vat ? vat.gross : linesTotal(filled)
    // VAT kept back is paid to the tax office and never to the vendor.
    const keptBack = vat && vendor?.withholdsVat ? vat.tax : 0
    const lineProblem = (line) => {
        if (!String(line.description).trim()) return 'Say what it is for.'
        if (!(Number(line.quantity) > 0)) return 'The quantity has to be more than 0.'
        if ([line.unitPrice, line.discount, line.tax].some((value) => Number(value) < 0)) return 'Amounts cannot be negative.'
        if ((Number(line.discount) || 0) > (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)) return 'The discount is more than the line is worth.'
        return ''
    }
    const future = postingDate > addDays(today(), 1)
    const early = !!minDate && postingDate < minDate
    const dueEarly = !!dueDate && dueDate < postingDate
    const problems = [
        !vendorId && 'Choose the vendor.',
        vendor && !inUse(vendor) && `${vendor.name} is marked as no longer used. Use them again from their page, or choose another vendor.`,
        !filled.length && 'Add at least one line.',
        filled.some(lineProblem) && 'One of the lines needs a fix, shown under it.',
        filled.length && total <= 0 && 'The lines come to nothing. Enter an amount on at least one line.',
        future && 'A date that far ahead cannot be used.',
        early && 'Without backlog access only today can be used.',
        dueEarly && 'The due date cannot be before the bill date.',
    ].filter(Boolean)
    const setLine = (at, changes) => setLines((was) => was.map((line, index) => (index === at ? { ...line, ...changes } : line)))

    const submit = () => {
        setTried(true)
        if (problems.length || busy) return
        onSave({
            vendorId,
            vendorInvoiceNo: vendorInvoiceNo.trim(),
            postingDate,
            ...(dueDate ? { dueDate } : {}),
            notes: notes.trim(),
            lines: filled.map((line) => ({
                description: String(line.description).trim(),
                quantity: Number(line.quantity),
                unitPrice: Number(line.unitPrice) || 0,
                discount: Number(line.discount) || 0,
                ...(vatOn ? (line.vatType ? { vatType: line.vatType, vatCode: line.vatCode } : {}) : { tax: Number(line.tax) || 0 }),
                ...(line.account ? { expenseAccount: Number(line.account) } : {}),
                ...(line.costLines.length ? { costLines: line.costLines } : {}),
            })),
        })
    }

    return (
        <SlideOver
            wide
            className='bpx-form'
            title='New bill'
            subtitle='Posted to the accounts when it is saved. Stock bought goes through Purchases instead, so it reaches a warehouse.'
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <span className='bpx-total'>Total <strong>{money(total)}</strong></span>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Posting...' : 'Post bill'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'><span role='alert'>{problem}</span></Notice></div> : null}
            {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Before it can be posted'>{problems.map((text) => <span key={text} className='bpx-line-note' role='alert'>{text}</span>)}</Notice></div> : null}

            <div className='bpx-fields'>
                <Field label='Vendor' hint={!choosable.length ? 'There are no vendors in use yet. Add one first.' : vendor ? `Paid within ${terms} ${terms === 1 ? 'day' : 'days'}.` : undefined}>
                    <select value={vendorId} disabled={busy} onChange={(event) => setVendorId(event.target.value)}>
                        <option value=''>Choose a vendor</option>
                        {choosable.map((entry) => <option key={entry._id} value={entry._id}>{nameOf(entry.name, entry.vendorNo)}</option>)}
                        {vendor && !inUse(vendor) ? <option value={vendor._id}>{nameOf(vendor.name, vendor.vendorNo)}, no longer used</option> : null}
                    </select>
                </Field>
                <Field label='Their invoice number' hint='Optional. The number on the paper or email from the vendor, to find it later.'>
                    <input value={vendorInvoiceNo} maxLength={60} disabled={busy} onChange={(event) => setVendorInvoiceNo(event.target.value)} />
                </Field>
                <Field label='Bill date' hint={future ? 'A date that far ahead cannot be used.' : early ? 'Without backlog access only today can be used.' : undefined}>
                    <input type='date' value={postingDate} min={minDate || undefined} disabled={busy} onChange={(event) => setPostingDate(event.target.value)} />
                </Field>
                <Field label='Due date' hint={dueEarly ? 'It cannot be before the bill date.' : dueDate ? 'Clear it to follow the vendor\'s payment terms.' : `Left empty, it is ${terms} ${terms === 1 ? 'day' : 'days'} after the bill date${postingDate ? `, ${addDays(postingDate, terms)}` : ''}.`}>
                    <input type='date' value={dueDate} min={postingDate || undefined} disabled={busy} onChange={(event) => setDueDate(event.target.value)} />
                </Field>
            </div>
            {onAddVendor ? <div className='bpx-more'><Button small disabled={busy} onClick={onAddVendor}>New vendor</Button></div> : null}

            <h3 className='bpx-heading'>Lines</h3>
<p className='ux-note bpx-note'>{vatOn ? 'Discount is an amount taken off the line. Choose the VAT as the vendor\'s own invoice shows it. If they charged none, choose Exempt, because only VAT they charged can be claimed back.' : 'Discount is an amount taken off the line and tax an amount added to it.'} An account left on Accounting Links follows Settings.</p>
            <div className='ux-card bpx-rows'>
                <TableRoom>
                    <table className='ux-table bpx-grid'>
                        <thead><tr><th>#</th><th>What it is for</th><th>Quantity</th><th>Unit price</th><th>Discount</th><th>{vatOn ? 'VAT' : 'Tax'}</th><th>Expense account</th>{costs.on ? <th>Cost lines</th> : null}<th className='is-number'>Amount</th><th aria-label='Remove' /></tr></thead>
                        <tbody>{lines.map((line, index) => {
                            const wrong = tried && filled.includes(line) ? lineProblem(line) : ''
                            return [
                                <tr key={index} className={wrong ? 'is-warn' : undefined}>
                                    <td className='ux-id'>{index + 1}</td>
                                    <td><input className='ux-input bpx-desc' aria-label={`What it is for, line ${index + 1}`} disabled={busy} value={line.description} maxLength={200} onChange={(event) => setLine(index, { description: event.target.value })} /></td>
                                    <td><input disabled={busy} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Quantity, line ${index + 1}`} value={twoDp(line.quantity)} onChange={(event) => setLine(index, { quantity: event.target.value })} /></td>
                                    <td><input disabled={busy} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Unit price, line ${index + 1}`} value={twoDp(line.unitPrice)} onChange={(event) => setLine(index, { unitPrice: event.target.value })} /></td>
                                    <td><input disabled={busy} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Discount, line ${index + 1}`} value={twoDp(line.discount)} onChange={(event) => setLine(index, { discount: event.target.value })} /></td>
                                    <td>{vatOn ? <VatCell line={line} vat={vatOf(line)} usual={accountVat({ code: line.account })?.vatType || vatSettings.areas.bills} disabled={busy} at={index} onChange={(vatType) => setLine(index, { vatType })} /> : <input disabled={busy} className='ux-input bpx-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Tax, line ${index + 1}`} value={twoDp(line.tax)} onChange={(event) => setLine(index, { tax: event.target.value })} />}</td>
                                    <td>
                                        <select disabled={busy} className='bpx-account' aria-label={`Expense account, line ${index + 1}`} value={line.account} onChange={(event) => setLine(index, { account: event.target.value })}>
                                            <option value=''>From Accounting Links</option>
                                            {accounts.map((account) => <option key={account['g/l code']} value={String(account['g/l code'])}>{account['g/l code']} {account.name}</option>)}
                                        </select>
                                    </td>
                                    {costs.on ? <td><CostLinePicker cell costs={costs} value={line.costLines} onChange={(costLines) => setLine(index, { costLines })} disabled={busy} label={`line ${index + 1}`} /></td> : null}
                                    <td className='is-number'>{money(vatOn ? vatOf(line).gross : lineAmount(line))}</td>
                                    <td>{lines.length > 1 ? <Button variant='quiet' small disabled={busy} onClick={() => setLines((was) => was.filter((_, at) => at !== index))}>Remove</Button> : null}</td>
                                </tr>,
                                wrong ? <tr key={`${index}-wrong`} className='bpx-row-problem'><td colSpan={costs.on ? 10 : 9}><p className='bpx-error' role='alert'>Line {index + 1}: {wrong}</p></td></tr> : null,
                            ]
                        })}</tbody>
                    </table>
                </TableRoom>
            </div>
            <div className='bpx-more'><Button small disabled={busy || lines.length >= 200} onClick={() => setLines((was) => [...was, { ...blankLine(), costLines: was[was.length - 1]?.costLines || [] }])}>Add a line</Button></div>

            {vat ? <VatFigures vat={vat} withheld={keptBack} className='bpx-facts' /> : null}
            {keptBack ? <p className='ux-note'>{vendor.name} is paid {money(total - keptBack)}. The {money(keptBack)} of VAT goes to the tax office.</p> : null}
            {vat?.tax && !vendor?.taxId && vendor ? <div className='ux-message'><Notice tone='warn' title='No tax ID for this vendor'>VAT can only be claimed back from an invoice that shows the vendor's tax ID. Add it on their page, or choose Exempt if they charged no VAT.</Notice></div> : null}
            <div className='bpx-fields'>
                <Field label='Notes' wide>
                    <textarea rows={3} value={notes} maxLength={1000} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
                </Field>
            </div>
        </SlideOver>
    )
}

export default BillForm
