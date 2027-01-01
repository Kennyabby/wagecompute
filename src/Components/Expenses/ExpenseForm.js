import { useState } from 'react'
import { Button, Field, Notice, SlideOver, Stat } from '../Shared/ui/kit'
import { blankLeg, blankLine, lineAmount, linesTotal, money, round2, today } from './expenseFields'
import { CostLineFields, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'
import { VAT_SHORT, vatChoice, vatOn } from '../../Resources/vatRules'
import { VatFigures, VatRate, VatSelect, useVat } from '../Shared/vat'

const FIRST = { expensesDepartment: '', vendorId: '', expensesHandler: '', expenseCategory: '', vatType: '', vatCode: '' }

/**
 * A new expense, or a rejected request changed and sent again. The amount is
 * the total of the lines, so the two always agree, and the payments have to
 * come to the same figure before it can be saved. Who was paid is a
 * registered vendor, as on a purchase, so what each vendor received can be
 * followed from their own record.
 */
const ExpenseForm = ({
    start = null, approver, departments, employees, vendors = [], accounts, methods, minDate, busy, problem, onSave, onClose, onAddAccount, onSetMethods, onAddVendor,
}) => {
    const source = start?.fields || null
    const [fields, setFields] = useState(() => (source ? { ...FIRST, ...Object.fromEntries(Object.keys(FIRST).map((key) => [key, source[key] || ''])) } : { ...FIRST, expensesDepartment: departments.length === 1 ? departments[0] : '' }))
    const [lines, setLines] = useState(() => (source?.expenseLines?.length ? source.expenseLines.map((line) => ({ description: line.description || '', quantity: String(line.quantity ?? ''), unitPrice: String(line.unitPrice ?? '') })) : [blankLine()]))
    const [legs, setLegs] = useState(() => {
        const kept = Array.isArray(source?.paymentMethods) && source.paymentMethods.length ? source.paymentMethods : source?.expensesBank ? [{ payPoint: source.expensesBank, amount: source.expensesAmount }] : []
        return kept.length ? kept.map((leg) => ({ payPoint: leg.payPoint || '', amount: String(leg.amount ?? '') })) : [{ ...blankLeg(), payPoint: methods.length === 1 ? methods[0].name : '' }]
    })
    const [date, setDate] = useState(() => (start?.date && start.date <= today() && (!minDate || start.date >= minDate) ? start.date : today()))
    const costs = useCostLines()
    const [costLines, setCostLines] = useState(() => source?.costLines || [])
    const [tried, setTried] = useState(false)

    const set = (name) => (event) => setFields((was) => ({ ...was, [name]: event.target.value }))
    const setLine = (at, name, value) => setLines((was) => was.map((line, index) => (index === at ? { ...line, [name]: value } : line)))
    const setLeg = (at, name, value) => setLegs((was) => was.map((leg, index) => (index === at ? { ...leg, [name]: value } : leg)))

    const used = lines.filter((line) => line.description.trim() || Number(line.quantity) || Number(line.unitPrice))
    const amount = linesTotal(used)
    const unnamed = used.filter((line) => !line.description.trim())
    const unpriced = used.filter((line) => !(lineAmount(line) > 0))
    const paid = round2(legs.reduce((sum, leg) => sum + (Number(leg.amount) || 0), 0))
    const gap = round2(amount - paid)
    const blankLegs = legs.some((leg) => !leg.payPoint || !(Number(leg.amount) > 0))
    const future = date > today()
    const early = !!minDate && date < minDate
    const missing = [
        !fields.expensesDepartment && 'the department',
        !fields.vendorId && 'who was paid',
        !fields.expensesHandler && 'who handled it',
        !fields.expenseCategory && 'the category',
        !used.length && 'at least one line',
    ].filter(Boolean)
    const ready = !missing.length && !unnamed.length && !unpriced.length && !blankLegs && Math.abs(gap) < 0.01 && amount > 0 && !future && !early

    const submit = () => {
        setTried(true)
        if (!ready || busy) return
        const kept = used.map((line) => ({ description: line.description.trim(), quantity: Number(line.quantity) || 0, unitPrice: round2(line.unitPrice) }))
        const payments = legs.map((leg) => ({ payPoint: leg.payPoint, amount: round2(leg.amount) }))
        onSave({
            fields: {
                ...fields,
                // The server reads these from the vendor record again.
                expensesVendor: vendor?.name || '',
                vendorNo: vendor?.vendorNo || '',
                vendorName: vendor?.name || '',
                expensesAmount: amount,
                expenseLines: kept,
                // Older readers (the ledger note, the report, the printed
                // documents) read these two, so they stay filled.
                expensesDescription: kept.map((line) => line.description).join(', '),
                expensesBank: payments[0].payPoint,
                paymentMethods: payments,
                ...(costLines.length ? { costLines } : {}),
            },
            date,
        })
    }

    const vendor = vendors.find((entry) => String(entry._id) === String(fields.vendorId))
    const choosable = vendors.filter((entry) => entry.status !== 'inactive' || String(entry._id) === String(fields.vendorId))
    // A request sent before payees were vendors names them by typing only.
    const typed = !fields.vendorId && source?.expensesVendor ? source.expensesVendor : ''
    // What is filled in so far, kept while a new vendor is added elsewhere.
    const addVendor = onAddVendor ? () => onAddVendor({ fields: { ...fields, expenseLines: lines, paymentMethods: legs, expensesVendor: typed, costLines }, date }) : undefined
    // The amount is what was paid, so any VAT is inside it. Nobody's VAT is
    // claimed unless the form says the vendor charged it.
    const { settings: vatSettings, runs, accountVat } = useVat()
    // The form's own answer comes first, then the expense account's.
    const ofAccount = accountVat({ name: fields.expenseCategory })
    const vatRunning = runs(date)
    const carried = vatRunning ? vatChoice({ product: fields.vatType ? { vatType: fields.vatType, vatCode: fields.vatCode } : ofAccount, partner: vendor, area: 'expenses', side: 'purchase', settings: vatSettings }) : null
    const vatIn = carried ? { ...vatOn(amount, carried.type === 'exclusive' ? 'inclusive' : carried.type, carried.rate), type: carried.type } : null
    const activeEmployees = employees.filter((person) => !person.dismissalDate || String(person.i_d) === String(fields.expensesHandler))
    const lastLeg = legs.length - 1
    const othersPaid = round2(legs.slice(0, lastLeg).reduce((sum, leg) => sum + (Number(leg.amount) || 0), 0))
    const fixGap = legs.length === 1
        ? { label: `Pay all ${money(amount)} from it`, run: () => setLeg(0, 'amount', String(amount)) }
        : amount - othersPaid > 0 ? { label: `Put the other ${money(round2(amount - othersPaid))} on payment ${legs.length}`, run: () => setLeg(lastLeg, 'amount', String(round2(amount - othersPaid))) } : null

    return (
        <SlideOver
            wide
            className='exp-form'
            title={start ? 'Change and send again' : 'New expense'}
            subtitle={approver ? 'It is recorded and paid as soon as it is saved.' : 'Someone who approves expenses sees it before it is recorded.'}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : approver ? `Record expense${amount ? ` of ${money(amount)}` : ''}` : 'Send for approval'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {!accounts.length ? (
                <div className='ux-message'><Notice tone='warn' title='No expense accounts to choose from' action={onAddAccount ? <Button small onClick={onAddAccount}>Add an expense account</Button> : null}>Every expense is booked to an account under Expenses in the chart of accounts. {onAddAccount ? '' : 'Ask a workspace admin to add one.'}</Notice></div>
            ) : null}
            {!vendors.length ? (
                <div className='ux-message'><Notice tone='warn' title='No vendors yet' action={addVendor ? <Button small onClick={addVendor}>Add a vendor</Button> : null}>Every expense is paid to a registered vendor, so what each one received can be followed. {addVendor ? '' : 'Ask someone with Customers and Vendors access to add one.'}</Notice></div>
            ) : null}
            {!methods.length ? (
                <div className='ux-message'><Notice tone='warn' title='No payment methods for expenses' action={onSetMethods ? <Button small onClick={onSetMethods}>Open Settings</Button> : null}>Settings has no payment method offered for expenses. {onSetMethods ? 'Add Expenses to one under Payment Methods.' : 'Ask a workspace admin to add one under Payment Methods.'}</Notice></div>
            ) : null}

            <div className='exp-fields'>
                <Field label='Department'>
                    <select value={fields.expensesDepartment} onChange={set('expensesDepartment')}>
                        <option value=''>Choose a department</option>
                        {departments.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                </Field>
                <Field label='Paid to' hint={typed ? `Sent as "${typed}", which is not a registered vendor. Choose them from the list${addVendor ? ', or add them with New vendor' : ''}.` : addVendor ? 'The vendor the money went to. Not there yet? Press New vendor below.' : 'The vendor the money went to.'}>
                    <select value={fields.vendorId} onChange={set('vendorId')}>
                        <option value=''>Choose a vendor</option>
                        {choosable.map((entry) => <option key={entry._id} value={entry._id}>{entry.name || 'No name'}{entry.vendorNo ? ` (${entry.vendorNo})` : ''}{entry.status === 'inactive' ? ', no longer used' : ''}</option>)}
                        {fields.vendorId && !vendor && vendors.length ? <option value={fields.vendorId}>{source?.expensesVendor || 'A vendor'} (no longer registered)</option> : null}
                    </select>
                </Field>
                <Field label='Handled by'>
                    <select value={fields.expensesHandler} onChange={set('expensesHandler')}>
                        <option value=''>Choose who handled it</option>
                        {activeEmployees.map((person) => <option key={person.i_d} value={person.i_d}>{`${person.firstName || ''} ${person.lastName || ''}`.trim()} ({person.i_d}){person.position ? `, ${person.position}` : ''}</option>)}
                    </select>
                </Field>
                <Field label='Category' hint='The expense account it is booked to.'>
                    <select value={fields.expenseCategory} onChange={set('expenseCategory')}>
                        <option value=''>Choose a category</option>
                        {accounts.map((account) => <option key={account['g/l code']} value={account.name}>{account.name} ({account['g/l code']})</option>)}
                        {fields.expenseCategory && !accounts.some((account) => account.name === fields.expenseCategory) ? <option value={fields.expenseCategory}>{fields.expenseCategory} (no longer an expense account)</option> : null}
                    </select>
                </Field>
                <Field label='Expense date' hint={future ? 'A date in the future cannot be used.' : early ? 'Without backlog access only today can be used.' : 'When the money was spent.'}>
                    <input type='date' value={date} min={minDate || undefined} max={today()} onChange={(event) => setDate(event.target.value)} />
                </Field>
            </div>
            {(addVendor || (onAddAccount && accounts.length)) ? (
                <div className='exp-more exp-buttons'>
                    {addVendor ? <Button small onClick={addVendor}>New vendor</Button> : null}
                    {onAddAccount && accounts.length ? <Button small onClick={onAddAccount}>Add an expense account</Button> : null}
                </div>
            ) : null}

            <CostLineFields costs={costs} value={costLines} onChange={setCostLines} disabled={busy} account={accounts.find((entry) => entry.name === fields.expenseCategory)?.['g/l code']} />

            <h3 className='exp-heading'>What it was for</h3>
            <div className='ux-card exp-lines-card'>
                <table className='ux-table exp-lines'>
                    <thead><tr><th>Description</th><th className='is-number'>Quantity</th><th className='is-number'>Unit price</th><th className='is-number'>Amount</th><th><span className='exp-sr'>Remove</span></th></tr></thead>
                    <tbody>
                        {lines.map((line, index) => (
                            <tr key={index}>
                                <td data-label='Description'><input className='ux-input' aria-label={`Description, line ${index + 1}`} value={line.description} maxLength={200} onChange={(event) => setLine(index, 'description', event.target.value)} /></td>
                                <td data-label='Quantity' className='is-number'><input className='ux-input exp-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Quantity, line ${index + 1}`} value={twoDp(line.quantity)} onChange={(event) => setLine(index, 'quantity', event.target.value)} /></td>
                                <td data-label='Unit price' className='is-number'><input className='ux-input exp-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`Unit price, line ${index + 1}`} value={twoDp(line.unitPrice)} onChange={(event) => setLine(index, 'unitPrice', event.target.value)} /></td>
                                <td data-label='Amount' className='is-number'>{money(lineAmount(line))}</td>
                                <td>{lines.length > 1 ? <Button variant='quiet' small aria-label={`Remove line ${index + 1}`} onClick={() => setLines((was) => was.filter((_, at) => at !== index))}>Remove</Button> : null}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className='exp-more'><Button small onClick={() => setLines((was) => [...was, blankLine()])}>Add a line</Button></div>
            {tried && unnamed.length ? <p className='exp-error' role='alert'>Describe every line that has an amount.</p> : null}
            {tried && unpriced.length ? <p className='exp-error' role='alert'>Give every line a quantity and a unit price, or remove it.</p> : null}

            <div className='ux-stats exp-totals'>
                <Stat label='Amount' value={money(amount)} note={`The total of ${used.length === 1 ? 'the line' : `the ${used.length} lines`}`} />
                <Stat label='Payments' value={money(paid)} tone={Math.abs(gap) >= 0.01 ? 'warn' : ''} note={Math.abs(gap) < 0.01 ? 'Matches the amount' : gap > 0 ? `${money(gap)} short` : `${money(-gap)} over`} />
            </div>

            {vatIn ? (
                <>
                    <div className='exp-fields'>
                        <VatSelect value={fields.vatType} first={ofAccount ? `Usual for ${fields.expenseCategory}: ${VAT_SHORT[ofAccount.vatType === 'exclusive' ? 'inclusive' : ofAccount.vatType]}` : `Usual: ${VAT_SHORT[vatSettings.areas.expenses]}`} skip={['exclusive']} hint='Choose VAT inclusive only if the receipt shows VAT. That is the only VAT that can be claimed back.' onChange={(vatType) => setFields((was) => ({ ...was, vatType }))} />
                        {fields.vatType === 'inclusive' ? <VatRate settings={vatSettings} type='inclusive' value={fields.vatCode} onChange={(vatCode) => setFields((was) => ({ ...was, vatCode }))} /> : null}
                    </div>
                    {vatIn.tax ? <VatFigures vat={{ ...vatIn, lines: [{ type: 'standard', rate: carried.rate, net: vatIn.net, tax: vatIn.tax }] }} total={amount} /> : null}
                    {vatIn.tax && vendor && !vendor.taxId ? <div className='ux-message'><Notice tone='warn' title='No tax ID for this vendor'>VAT can only be claimed back from a receipt that shows the vendor's tax ID. Add it on their page in Customers and Vendors.</Notice></div> : null}
                </>
            ) : null}

            <h3 className='exp-heading'>How it was paid</h3>
            {legs.map((leg, index) => (
                <div className='exp-pay-row' key={index}>
                    <Field label='Paid from'>
                        <select value={leg.payPoint} onChange={(event) => setLeg(index, 'payPoint', event.target.value)}>
                            <option value=''>Choose a payment method</option>
                            {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                            {leg.payPoint && !methods.some((method) => method.name === leg.payPoint) ? <option value={leg.payPoint}>{leg.payPoint} (no longer offered for expenses)</option> : null}
                        </select>
                    </Field>
                    <Field label={legs.length > 1 ? `Amount ${index + 1}` : 'Amount'}>
                        <input type='number' min='0' step='any' inputMode='decimal' value={twoDp(leg.amount)} onChange={(event) => setLeg(index, 'amount', event.target.value)} />
                    </Field>
                    {legs.length > 1 ? <Button variant='quiet' small aria-label={`Remove payment ${index + 1}`} onClick={() => setLegs((was) => was.filter((_, at) => at !== index))}>Remove</Button> : null}
                </div>
            ))}
            <div className='exp-more'><Button small disabled={methods.length < 2} onClick={() => setLegs((was) => [...was, blankLeg()])}>Split across another method</Button></div>
            {amount > 0 && Math.abs(gap) >= 0.01 ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={gap > 0 ? `The payments are ${money(gap)} short of the amount` : `The payments are ${money(-gap)} more than the amount`} action={fixGap ? <Button small onClick={fixGap.run}>{fixGap.label}</Button> : null}>
                        The payments have to come to {money(amount)}, the total of the lines.
                    </Notice>
                </div>
            ) : null}
            {tried && blankLegs ? <p className='exp-error' role='alert'>Choose a payment method and enter an amount on every payment.</p> : null}
            {tried && missing.length ? <p className='exp-error' role='alert'>Still needed: {missing.join(', ')}.</p> : null}
        </SlideOver>
    )
}

export default ExpenseForm
