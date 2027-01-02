import { useEffect, useRef, useState } from 'react'
import { Button, Check, Dialog, Field, Loading, Notice, SlideOver, Stat, TableRoom } from '../Shared/ui/kit'
import { CostLineFields, useCostLines } from '../Shared/costLines'
import { VatSelect, useVat } from '../Shared/vat'
import { VAT_SHORT } from '../../Resources/vatRules'
import { twoDp } from '../../Resources/twoDp'
import { showDate } from '../Employees/employeeFields'
import { METHODS, countOf, money, nameOf, round2, today } from './assetFields'
import { newKey } from './orderFields'

const LINE = { name: '', description: '', groupId: '', quantity: '1', unitPrice: '', oneRecord: false, location: '', vatType: '', costLines: [] }
const Problem = ({ title = 'Not saved', children }) => (children ? <div className='ux-message'><Notice tone='warn' title={title}><span role='alert'>{children}</span></Notice></div> : null)
const VendorSelect = ({ vendors, value, onChange, disabled, empty }) => (
    <select value={value} disabled={disabled} onChange={onChange}>
        <option value=''>{empty}</option>
        {vendors.filter((entry) => entry.status !== 'inactive' || String(entry._id) === value).map((entry) => <option key={entry._id} value={entry._id}>{nameOf(entry.name, entry.vendorNo)}</option>)}
    </select>
)
const day = (minDate) => (minDate ? 'Without backlog access only today can be used.' : 'Up to today.')

/** What is needed, why, and what it should cost. */
export const RequestForm = ({ start = null, groups, vendors, places, busy, problem, budgetWarning, onSave, onClose, onAddVendor }) => {
    const [key] = useState(newKey)
    const [fields, setFields] = useState(() => ({ reason: start?.reason || '', neededBy: start?.neededBy || '', vendorId: start?.vendorId || '' }))
    const [lines, setLines] = useState(() => (start?.lines?.length ? start.lines.map((line) => ({ ...LINE, ...line, quantity: String(line.quantity), unitPrice: String(line.unitPrice) })) : [LINE]))
    const [tried, setTried] = useState(false)
    const costs = useCostLines()
    const { settings: vat, runs } = useVat()
    const taxed = runs(today())
    const set = (name) => (event) => { const { value } = event.target; setFields((was) => ({ ...was, [name]: value })) }
    const setLine = (at, changes) => setLines((was) => was.map((line, index) => (index === at ? { ...line, ...changes } : line)))
    const total = round2(lines.reduce((n, line) => n + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0), 0))
    const problems = [
        !fields.reason.trim() && 'Say what it is needed for.',
        lines.some((line) => !line.name.trim()) && 'Give every asset a name.',
        lines.some((line) => !(Number(line.quantity) >= 1) || !Number.isInteger(Number(line.quantity))) && 'Enter how many of each, as a whole number.',
        lines.some((line) => !(Number(line.unitPrice) > 0)) && 'Enter the price expected for each.',
    ].filter(Boolean)
    const submit = (seen) => { setTried(true); if (!problems.length && !busy) onSave({ key, id: start?._id, ...fields, budgetSeen: seen === true, lines: lines.map((line) => ({ ...line, quantity: Number(line.quantity), unitPrice: round2(line.unitPrice) })) }) }
    return (
        <SlideOver wide className='ast-form' title={start?._id ? `Change ${start.orderNo} and send it again` : 'Ask for an asset'} subtitle='It is ordered once it is approved. Nothing goes into the books until it is received.' onClose={() => { if (!busy) onClose() }}
            footer={<><Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy} onClick={() => submit(budgetWarning)}>{busy ? 'Sending...' : budgetWarning ? 'Send it all the same' : 'Send for approval'}</Button></>}>
            <Problem title={budgetWarning ? 'Over a budget' : 'Not sent'}>{problem}</Problem>
            <div className='ast-fields'>
                <Field label='What it is needed for' wide><textarea rows={2} maxLength={1000} value={fields.reason} disabled={busy} onChange={set('reason')} /></Field>
                <Field label='Needed by' hint='Optional.'><input type='date' value={fields.neededBy} disabled={busy} onChange={set('neededBy')} /></Field>
                <Field label='Vendor' hint='Optional. It can be chosen when it is ordered.'><VendorSelect vendors={vendors} value={fields.vendorId} disabled={busy} empty='Choose later' onChange={set('vendorId')} /></Field>
            </div>
            {onAddVendor ? <div className='ast-more'><Button small disabled={busy} onClick={onAddVendor}>New vendor</Button></div> : null}
            {lines.map((line, at) => (
                <fieldset className='ast-line' key={at}>
                    <legend>{line.name || `Asset ${at + 1}`}</legend>
                    <div className='ast-fields'>
                        <Field label='Name'><input value={line.name} maxLength={120} disabled={busy} onChange={(event) => setLine(at, { name: event.target.value })} /></Field>
                        <Field label='Group' hint='Sets how it depreciates and the accounts it posts to.'><select value={line.groupId} disabled={busy} onChange={(event) => setLine(at, { groupId: event.target.value })}><option value=''>No group</option>{groups.map((group) => <option key={group._id} value={group._id}>{group.name}</option>)}</select></Field>
                        <Field label='How many'><input type='number' min='1' step='1' inputMode='numeric' value={line.quantity} disabled={busy} onChange={(event) => setLine(at, { quantity: event.target.value })} /></Field>
                        <Field label='Price expected for one'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(line.unitPrice)} disabled={busy} onChange={(event) => setLine(at, { unitPrice: event.target.value })} /></Field>
                        {taxed ? <VatSelect value={line.vatType} first={`Usual: ${VAT_SHORT[vat.areas.bills]}`} hint='Land and buildings are exempt.' disabled={busy} onChange={(vatType) => setLine(at, { vatType })} /> : null}
                        <Field label='Where it will be'><input list='ast-order-places' value={line.location} maxLength={80} disabled={busy} onChange={(event) => setLine(at, { location: event.target.value })} /></Field>
                        <Field label='Details' wide hint='Make, model, size or anything the buyer should know.'><input value={line.description} maxLength={500} disabled={busy} onChange={(event) => setLine(at, { description: event.target.value })} /></Field>
                    </div>
                    {Number(line.quantity) > 1 ? <Check label='Keep them as one record in the register' note='For alike items that are not followed one by one, such as 40 chairs. Otherwise each gets its own number.' checked={line.oneRecord} disabled={busy} onChange={(event) => setLine(at, { oneRecord: event.target.checked })} /> : null}
                    <CostLineFields costs={costs} value={line.costLines || []} onChange={(costLines) => setLine(at, { costLines })} disabled={busy} note='Its cost and depreciation follow these.' />
                    {lines.length > 1 ? <div className='ast-more'><Button small disabled={busy} onClick={() => setLines((was) => was.filter((_, index) => index !== at))}>Remove this asset</Button></div> : null}
                </fieldset>
            ))}
            <datalist id='ast-order-places'>{places.map((place) => <option key={place} value={place} />)}</datalist>
            <div className='ast-more'><Button small disabled={busy || lines.length >= 100} onClick={() => setLines((was) => [...was, LINE])}>Add another asset</Button></div>
            <div className='ux-stats is-headline ast-totals'><Stat label='Price expected' value={money(total)} note={taxed ? 'Any VAT is added when it is sent' : undefined} /></div>
            {tried && problems.length ? <p className='ast-error' role='alert'>{problems.join(' ')}</p> : null}
        </SlideOver>
    )
}

export const PlaceDialog = ({ order, vendors, busy, problem, onSave, onClose, onAddVendor }) => {
    const [form, setForm] = useState({ vendorId: order.vendorId || '', expectedOn: order.expectedOn || '', vendorReference: order.vendorReference || '' })
    const set = (name) => (event) => { const { value } = event.target; setForm((was) => ({ ...was, [name]: value })) }
    return (
        <Dialog title={`Order ${order.orderNo}`} onClose={onClose} onSubmit={() => { if (form.vendorId && !busy) onSave(form) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !form.vendorId}>{busy ? 'Saving...' : 'Mark as ordered'}</Button></>}>
            <Problem>{problem}</Problem>
            <p>Record that it has been ordered from the vendor. Nothing is posted until it arrives.</p>
            <Field label='Vendor'><VendorSelect vendors={vendors} value={form.vendorId} disabled={busy} empty='Choose a vendor' onChange={set('vendorId')} /></Field>
            {onAddVendor ? <div className='ast-more'><Button small disabled={busy} onClick={onAddVendor}>New vendor</Button></div> : null}
            <Field label='Should arrive on' hint='Optional.'><input type='date' value={form.expectedOn} disabled={busy} onChange={set('expectedOn')} /></Field>
            <Field label="Vendor's quote or order number" hint='Optional.'><input value={form.vendorReference} maxLength={60} disabled={busy} onChange={set('vendorReference')} /></Field>
        </Dialog>
    )
}

/** What came in, in full or in part, with the invoice on the same form for someone who may do both. */
export const ReceiveForm = ({ order, may, places, minDate, busy, problem, onSave, onClose }) => {
    const [key] = useState(newKey)
    const left = order.lines.filter((line) => line.quantity > (line.received || 0))
    const [lines, setLines] = useState(() => Object.fromEntries(left.map((line) => [line.id, { quantity: String(line.quantity - (line.received || 0)), serials: '', location: line.location || '' }])))
    const [facts, setFacts] = useState({ postingDate: today(), deliveryNote: '', note: '' })
    const [withInvoice, setWithInvoice] = useState(false)
    const [invoice, setInvoice] = useState({ vendorInvoiceNo: '', invoiceDate: today(), dueDate: '' })
    const [tried, setTried] = useState(false)
    const setLine = (id, changes) => setLines((was) => ({ ...was, [id]: { ...was[id], ...changes } }))
    const fact = (name) => (event) => { const { value } = event.target; setFacts((was) => ({ ...was, [name]: value })) }
    const paper = (name) => (event) => { const { value } = event.target; setInvoice((was) => ({ ...was, [name]: value })) }
    const came = left.map((line) => ({ line, quantity: Number(lines[line.id].quantity) || 0, serials: lines[line.id].serials.split(/[\n,]/).map((text) => text.trim()).filter(Boolean), location: lines[line.id].location })).filter((entry) => entry.quantity > 0)
    const problems = [
        !came.length && 'Enter how many came in.',
        came.some((entry) => !Number.isInteger(entry.quantity) || entry.quantity > entry.line.quantity - (entry.line.received || 0)) && 'One of the quantities is more than is still to come, or is not a whole number.',
        came.some((entry) => entry.serials.length > (entry.line.oneRecord ? 1 : entry.quantity)) && 'There are more serial numbers than assets on one of the lines.',
        (facts.postingDate > today() || (!!minDate && facts.postingDate < minDate)) && 'Choose a date you may use.',
        withInvoice && !invoice.vendorInvoiceNo.trim() && "Enter the number on the vendor's invoice.",
    ].filter(Boolean)
    const submit = () => { setTried(true); if (!problems.length && !busy) onSave({ key, id: order._id, ...facts, lines: came.map(({ line, ...entry }) => ({ id: line.id, ...entry })), ...(withInvoice ? { invoice } : {}) }) }
    return (
        <SlideOver wide className='ast-form' title={`Receive ${order.orderNo}`} subtitle={`From ${nameOf(order.vendorName, order.vendorNo)}`} onClose={() => { if (!busy) onClose() }}
            footer={<><Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : withInvoice ? 'Receive and record the invoice' : 'Receive'}</Button></>}>
            <Problem title='Not received'>{problem}</Problem>
            <p className='ux-note'>Each asset goes into the register and the books at the price expected. What did not come stays on the order.</p>
            <div className='ast-fields'>
                <Field label='Date received' hint={day(minDate)}><input type='date' value={facts.postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={fact('postingDate')} /></Field>
                <Field label='Delivery note number' hint='Optional.'><input value={facts.deliveryNote} maxLength={60} disabled={busy} onChange={fact('deliveryNote')} /></Field>
            </div>
            {left.map((line) => {
                const mine = lines[line.id]
                return (
                    <fieldset className='ast-line' key={line.id}>
                        <legend>{line.name}</legend>
                        <div className='ast-fields'>
                            <Field label='Came in now' hint={`${line.quantity - (line.received || 0)} of ${line.quantity} still to come.`}><input type='number' min='0' step='1' max={line.quantity - (line.received || 0)} inputMode='numeric' aria-label={`How many ${line.name} came in`} value={mine.quantity} disabled={busy} onChange={(event) => setLine(line.id, { quantity: event.target.value })} /></Field>
                            <Field label='Where it is'><input list='ast-receive-places' value={mine.location} maxLength={80} disabled={busy} onChange={(event) => setLine(line.id, { location: event.target.value })} /></Field>
                            <Field label={line.oneRecord ? 'Serial number' : 'Serial numbers'} wide hint={line.oneRecord ? 'Optional. These are kept as one record.' : 'Optional. One on each line, in the order they are numbered.'}><textarea rows={Math.min(Math.max(Number(mine.quantity) || 1, 1), 5)} value={mine.serials} disabled={busy} onChange={(event) => setLine(line.id, { serials: event.target.value })} /></Field>
                        </div>
                    </fieldset>
                )
            })}
            <datalist id='ast-receive-places'>{places.map((place) => <option key={place} value={place} />)}</datalist>
            {may.both ? <Check label='The invoice came with it, at the price expected' note='Records what is owed at the same time. Leave it off if the price or any charge is different, and record the invoice after.' checked={withInvoice} disabled={busy} onChange={(event) => setWithInvoice(event.target.checked)} />
                : <p className='ux-note'>{may.invoice ? 'Someone else records the invoice for what you receive.' : 'Someone who records invoices does the rest when the invoice comes.'}</p>}
            {withInvoice ? (
                <div className='ast-fields'>
                    <Field label="Number on the vendor's invoice"><input value={invoice.vendorInvoiceNo} maxLength={60} disabled={busy} onChange={paper('vendorInvoiceNo')} /></Field>
                    <Field label='Invoice date'><input type='date' value={invoice.invoiceDate} max={today()} disabled={busy} onChange={paper('invoiceDate')} /></Field>
                    <Field label='Due date' hint="Left empty, it follows the vendor's terms."><input type='date' value={invoice.dueDate} min={facts.postingDate} disabled={busy} onChange={paper('dueDate')} /></Field>
                </div>
            ) : null}
            <Field label='Notes' wide hint='Optional.'><input value={facts.note} maxLength={500} disabled={busy} onChange={fact('note')} /></Field>
            {tried && problems.length ? <p className='ast-error' role='alert'>{problems.join(' ')}</p> : null}
        </SlideOver>
    )
}

/** Puts received assets into use, which starts their depreciation. */
export const UseDialog = ({ assets, employees, places, minDate, busy, problem, onSave, onClose }) => {
    const [form, setForm] = useState({ day: today(), location: assets.length === 1 ? assets[0].location || '' : '', custodian: '', usefulLifeMonths: assets.length === 1 && assets[0].usefulLifeMonths ? String(assets[0].usefulLifeMonths) : '', depreciationMethod: '', residualRate: '' })
    const set = (name) => (event) => { const { value } = event.target; setForm((was) => ({ ...was, [name]: value })) }
    const floor = [minDate, ...assets.map((asset) => asset.postingDate)].filter(Boolean).sort().pop()
    const wrong = form.day < floor || form.day > today()
    return (
        <Dialog title={assets.length === 1 ? `Put ${assets[0].name} into use` : `Put ${assets.length} assets into use`} onClose={onClose} onSubmit={() => { if (!wrong && !busy) onSave({ ...form, ids: assets.map((asset) => String(asset._id)) }) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || wrong}>{busy ? 'Saving...' : 'Put into use'}</Button></>}>
            <Problem>{problem}</Problem>
            <p>{assets.map((asset) => nameOf(asset.name, asset.assetNo)).slice(0, 8).join(', ')}{assets.length > 8 ? ` and ${assets.length - 8} more` : ''}. Depreciation starts the month after.</p>
            <Field label='In use from' hint={`From ${showDate(floor)} to today.`}><input type='date' value={form.day} min={floor} max={today()} disabled={busy} onChange={set('day')} /></Field>
            <Field label='Where it is' hint='Left empty, it stays where it was received.'><input list='ast-use-places' value={form.location} maxLength={80} disabled={busy} onChange={set('location')} /></Field>
            <datalist id='ast-use-places'>{places.map((place) => <option key={place} value={place} />)}</datalist>
            <Field label='Looked after by'><select value={form.custodian} disabled={busy} onChange={set('custodian')}><option value=''>No one in particular</option>{employees.filter((person) => !person.dismissalDate).map((person) => <option key={person.i_d} value={person.i_d}>{nameOf(`${person.firstName || ''} ${person.lastName || ''}`.trim(), person.i_d)}</option>)}</select></Field>
            <Field label='How it depreciates'><select value={form.depreciationMethod} disabled={busy} onChange={set('depreciationMethod')}><option value=''>As its group says</option>{METHODS.map((method) => <option key={method.key} value={method.key}>{method.label}</option>)}</select></Field>
            <Field label='Useful life, in months' hint='Left empty, it follows the group.'><input type='number' min='1' max='1200' step='1' value={form.usefulLifeMonths} disabled={busy} onChange={set('usefulLifeMonths')} /></Field>
            <Field label='Residual value, percent of the cost' hint='Left empty, it follows the group.'><input type='number' min='0' max='99' step='any' value={form.residualRate} disabled={busy} onChange={set('residualRate')} /></Field>
        </Dialog>
    )
}

const CHARGE = { description: '', amount: '', onAssets: true, expenseAccount: '', vatType: '' }
/**
 * The vendor's invoice for assets already received. Amounts start as they
 * were expected. The server works out the VAT, what is owed and what changes.
 */
export const InvoiceForm = ({ order, assets, ask, minDate, busy, problem, onPost, onClose }) => {
    const [key] = useState(newKey)
    const [picked, setPicked] = useState(() => Object.fromEntries(assets.map((asset) => [asset._id, { on: asset.orderId === String(order._id), amount: String(asset.notInvoiced.price) }])))
    const [others, setOthers] = useState([])
    const [facts, setFacts] = useState({ vendorInvoiceNo: '', invoiceDate: today(), postingDate: today(), dueDate: '', notes: '' })
    const [setup, setSetup] = useState(null)
    const [seen, setSeen] = useState(null)
    const [wrong, setWrong] = useState('')
    const [tried, setTried] = useState(false)
    const turn = useRef(0)
    useEffect(() => { ask('assets/orders/setup').then((resp) => setSetup(resp?.ok ? resp : { costs: [] })) }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const chosen = assets.filter((asset) => picked[asset._id]?.on)
    const charged = others.filter((other) => other.description.trim() || Number(other.amount))
    const body = { ...facts, key, assets: chosen.map((asset) => ({ id: asset._id, amount: round2(picked[asset._id].amount) })), others: charged.map((other) => ({ ...other, amount: round2(other.amount) })) }
    const complete = body.assets.length > 0 && body.assets.every((asset) => asset.amount > 0) && body.others.every((other) => other.description.trim() && other.amount > 0)
    const figures = JSON.stringify([body.assets, body.others, facts.postingDate])
    useEffect(() => {
        if (!complete) { setSeen(null); setWrong(''); return undefined }
        const mine = turn.current + 1
        turn.current = mine
        const timer = setTimeout(async () => {
            const resp = await ask('assets/orders/check', body)
            if (turn.current !== mine) return
            setSeen(resp?.ok ? resp : null)
            setWrong(resp?.ok ? '' : resp?.mess || 'The invoice could not be worked out. Check the connection.')
        }, 500)
        return () => clearTimeout(timer)
    }, [figures]) // eslint-disable-line react-hooks/exhaustive-deps
    const problems = [
        !facts.vendorInvoiceNo.trim() && "Enter the number on the vendor's invoice.",
        (!facts.invoiceDate || facts.invoiceDate > today()) && "Enter the date on the vendor's invoice. It cannot be in the future.",
        (facts.postingDate > today() || (!!minDate && facts.postingDate < minDate)) && 'Choose a posting date you may use.',
        !body.assets.length && 'Choose the assets this invoice charges for.',
        body.assets.some((asset) => !(asset.amount > 0)) && 'Enter what the invoice charges for each asset.',
        body.others.some((other) => !other.description.trim() || !(other.amount > 0)) && 'Every other charge needs a description and an amount.',
    ].filter(Boolean)
    const set = (name) => (event) => { const { value } = event.target; setFacts((was) => ({ ...was, [name]: value })) }
    const setOther = (at, changes) => setOthers((was) => was.map((other, index) => (index === at ? { ...other, ...changes } : other)))
    const submit = () => { setTried(true); if (!problems.length && !wrong && !busy) onPost(body) }
    return (
        <SlideOver wide className='ast-form' title={`Invoice from ${order.vendorName || 'the vendor'}`} subtitle={`For assets received on ${order.orderNo}`} onClose={() => { if (!busy) onClose() }}
            footer={<><Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Posting...' : 'Post invoice'}</Button></>}>
            <Problem title='Not posted'>{problem}</Problem>
            <div className='ast-fields'>
                <Field label="Number on the vendor's invoice"><input value={facts.vendorInvoiceNo} maxLength={60} disabled={busy} onChange={set('vendorInvoiceNo')} /></Field>
                <Field label='Invoice date'><input type='date' value={facts.invoiceDate} max={today()} disabled={busy} onChange={set('invoiceDate')} /></Field>
                <Field label='Posting date' hint={setup?.vatOn ? 'The day it is owed from. Its VAT is claimed in this month.' : 'The day it is owed from.'}><input type='date' value={facts.postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={set('postingDate')} /></Field>
                <Field label='Due date' hint="Left empty, it follows the vendor's terms."><input type='date' value={facts.dueDate} min={facts.postingDate} disabled={busy} onChange={set('dueDate')} /></Field>
            </div>
            <h3 className='ast-heading'>Assets on the invoice</h3>
            <p className='ux-note'>Untick what this invoice does not charge for. It keeps waiting for its own.</p>
            <div className='ux-card'><TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>On it</th><th>Asset</th><th>Order</th><th>Amount</th><th className='is-number'>Expected cost</th><th className='is-number'>Actual cost</th></tr></thead>
                    <tbody>{assets.map((asset) => {
                        const worked = seen?.lines.find((line) => line.id === asset._id)
                        const mine = picked[asset._id]
                        const put = (changes) => setPicked((was) => ({ ...was, [asset._id]: { ...was[asset._id], ...changes } }))
                        return (
                            <tr key={asset._id}>
                                <td><input type='checkbox' aria-label={`${asset.name} (${asset.assetNo}) is on the invoice`} checked={mine.on} disabled={busy} onChange={(event) => put({ on: event.target.checked })} /></td>
                                <td>{asset.name}{asset.units > 1 ? `, ${asset.units} of them` : ''}<small className='ast-sub'>{[asset.assetNo, asset.serialNo].filter(Boolean).join(', ')}</small></td>
                                <td><span className='ux-id'>{asset.orderNo}</span></td>
                                <td><input className='ux-input ast-amount' type='number' min='0' step='any' inputMode='decimal' aria-label={`Amount for ${asset.name} (${asset.assetNo})`} value={twoDp(mine.amount)} disabled={busy || !mine.on} onChange={(event) => put({ amount: event.target.value })} /></td>
                                <td className='is-number'>{money(asset.notInvoiced.cost)}</td>
                                <td className='is-number'>{worked ? money(worked.actual) : '-'}{worked?.difference ? <small className='ast-sub'>{worked.difference > 0 ? '+' : ''}{money(worked.difference)}</small> : null}</td>
                            </tr>
                        )
                    })}</tbody>
                </table>
            </TableRoom></div>
            <h3 className='ast-heading'>Other charges</h3>
            <p className='ux-note'>Delivery, duty and installation belong to the cost of the asset. Training or a service plan is an expense.</p>
            {others.map((other, at) => (
                <fieldset className='ast-line' key={at}>
                    <legend>{other.description || `Charge ${at + 1}`}</legend>
                    <div className='ast-fields'>
                        <Field label='What for'><input value={other.description} maxLength={200} disabled={busy} onChange={(event) => setOther(at, { description: event.target.value })} /></Field>
                        <Field label='Amount'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(other.amount)} disabled={busy} onChange={(event) => setOther(at, { amount: event.target.value })} /></Field>
                        {!other.onAssets ? <Field label='Account'><select value={other.expenseAccount} disabled={busy} onChange={(event) => setOther(at, { expenseAccount: event.target.value })}><option value=''>The usual account for bills</option>{(setup?.costs || []).map((account) => <option key={account.code} value={account.code}>{account.name} ({account.code})</option>)}</select></Field> : null}
                        {setup?.vatOn ? <VatSelect value={other.vatType} first='Usual' disabled={busy} onChange={(vatType) => setOther(at, { vatType })} /> : null}
                    </div>
                    <Check label='Add it to the cost of the assets' note='Shared by what each one costs.' checked={other.onAssets} disabled={busy} onChange={(event) => setOther(at, { onAssets: event.target.checked })} />
                    <div className='ast-more'><Button small disabled={busy} onClick={() => setOthers((was) => was.filter((_, index) => index !== at))}>Remove this charge</Button></div>
                </fieldset>
            ))}
            <div className='ast-more'><Button small disabled={busy} onClick={() => setOthers((was) => [...was, CHARGE])}>Add a charge</Button></div>
            {wrong ? <Problem title='This invoice cannot be posted as it is'>{wrong}</Problem> : null}
            {complete && !seen && !wrong ? <Loading label='Working it out' rows={1} /> : null}
            {seen ? (
                <>
                    <div className='ux-stats ast-totals'>
                        <Stat label='Owed on this invoice' value={money(seen.total)} note={seen.vat?.withheld ? `${money(seen.vat.withheld)} VAT is kept back for the tax office` : undefined} />
                        {seen.vat ? <Stat label='VAT in it' value={money(seen.vat.tax)} note={`${money(seen.vat.claimed)} claimed back`} /> : null}
                        <Stat label='Expected cost' value={money(seen.expected)} />
                        <Stat label='Actual cost' value={money(seen.actual)} tone={seen.difference > 0 ? 'warn' : ''} note={seen.difference ? `${money(Math.abs(seen.difference))} ${seen.difference > 0 ? 'more' : 'less'} than expected` : 'As expected'} />
                    </div>
                    {seen.months ? <p className='ux-note'>{countOf(seen.months, 'month', 'months')} of depreciation already charged {seen.months === 1 ? 'changes' : 'change'} by {money(seen.depreciation)} in all, each on its own date.</p> : null}
                    {seen.disposals ? <p className='ux-note'>An asset here is already sold. What the sale made changes by {money(seen.disposals)}, on the day it was sold.</p> : null}
                </>
            ) : null}
            <Field label='Notes' wide hint='Optional.'><input value={facts.notes} maxLength={1000} disabled={busy} onChange={set('notes')} /></Field>
            {tried && problems.length ? <p className='ast-error' role='alert'>{problems.join(' ')}</p> : null}
        </SlideOver>
    )
}

export const PayBillDialog = ({ bill, methods, minDate, busy, problem, onSave, onClose }) => {
    const [form, setForm] = useState({ amount: String(bill.owed), payPoint: methods.length === 1 ? methods[0].name : '', postingDate: today(), receiptNo: '', notes: '' })
    const set = (name) => (event) => { const { value } = event.target; setForm((was) => ({ ...was, [name]: value })) }
    const amount = round2(form.amount)
    const wrong = !(amount > 0) ? 'Enter an amount more than zero.' : amount > bill.owed + 0.005 ? `Only ${money(bill.owed)} is owed.` : !form.payPoint ? 'Choose where the money came from.' : ''
    return (
        <Dialog title={`Pay ${bill.vendorName || 'the vendor'}, ${bill.billNo}`} onClose={onClose} onSubmit={() => { if (!wrong && !busy) onSave({ ...form, amount, billNo: bill.billNo, vendorId: bill.vendorId }) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !!wrong}>{busy ? 'Paying...' : `Pay ${money(amount)}`}</Button></>}>
            <Problem title='Not paid'>{problem}</Problem>
            <p>{money(bill.owed)} of {money(bill.total)} is still owed. Pay part of it now and the rest later if you need to.</p>
            <Field label='Amount'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.amount)} disabled={busy} onChange={set('amount')} /></Field>
            <Field label='Paid from'><select value={form.payPoint} disabled={busy} onChange={set('payPoint')}><option value=''>Choose a payment method</option>{methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}</select></Field>
            <Field label='Date' hint={day(minDate)}><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={set('postingDate')} /></Field>
            <Field label='Reference' hint='A transfer or receipt number, if there is one.'><input value={form.receiptNo} maxLength={80} disabled={busy} onChange={set('receiptNo')} /></Field>
            <Field label='Notes'><input value={form.notes} maxLength={1000} disabled={busy} onChange={set('notes')} /></Field>
            {wrong && form.amount !== '' ? <p className='ast-error' role='alert'>{wrong}</p> : null}
        </Dialog>
    )
}

export const ReasonDialog = ({ title, children, label, button, busy, problem, onSave, onClose }) => {
    const [reason, setReason] = useState('')
    return (
        <Dialog title={title} onClose={onClose} onSubmit={() => { if (reason.trim() && !busy) onSave(reason.trim()) }} footer={<><Button onClick={onClose}>Keep it</Button><Button variant='danger' type='submit' disabled={busy || !reason.trim()}>{busy ? 'Saving...' : button}</Button></>}>
            <Problem title='Not done'>{problem}</Problem>
            <p>{children}</p>
            <Field label={label}><textarea rows={2} maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></Field>
        </Dialog>
    )
}
