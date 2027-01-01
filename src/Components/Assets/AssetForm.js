import { useState } from 'react'
import { Button, Field, Notice, SlideOver, Stat } from '../Shared/ui/kit'
import { METHODS, money, monthlyOf, round2, today } from './assetFields'
import { CostLineFields, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'
import { VAT_SHORT, vatChoice, vatOn } from '../../Resources/vatRules'
import { VatFigures, VatRate, VatSelect, useVat } from '../Shared/vat'

const FIRST = {
    name: '', groupId: '', serialNo: '', location: '', custodian: '', vendorId: '', description: '',
    purchaseDate: '', postingDate: '', acquisitionCost: '', residualValue: '', usefulLifeMonths: '60',
    depreciationMethod: 'straight-line', annualDepreciationRate: '20', paidAmount: '', paymentMethod: '', vatType: '', vatCode: '',
}

/**
 * A new asset, or a draft being changed. It is saved as a draft and goes
 * into the books only when someone who may post assets posts it. The
 * vendor is a registered one, so what is still owed shows on their account.
 */
const AssetForm = ({ start = null, groups, vendors, employees, places, methods, minDate, busy, problem, onSave, onClose, onAddVendor, onAddGroup }) => {
    const [fields, setFields] = useState(() => {
        const kept = start ? Object.fromEntries(Object.keys(FIRST).map((key) => [key, start[key] === undefined || start[key] === null ? FIRST[key] : String(start[key])])) : {}
        // What was typed, which VAT claimed back is taken off to give the cost.
        if (start?.price) kept.acquisitionCost = String(start.price)
        if (start?.vat?.type && !kept.vatType) kept.vatType = start.vat.type
        return { ...FIRST, purchaseDate: today(), postingDate: today(), ...kept }
    })
    const costs = useCostLines()
    const [costLines, setCostLines] = useState(() => start?.costLines || [])
    const [tried, setTried] = useState(false)
    const set = (name) => (event) => {
        const { value } = event.target
        setFields((was) => {
            const next = { ...was, [name]: value }
            // A group brings its own way of depreciating, which can still be changed here.
            if (name === 'groupId') {
                const group = groups.find((entry) => String(entry._id) === value)
                if (group) {
                    next.depreciationMethod = group.depreciationMethod || next.depreciationMethod
                    next.usefulLifeMonths = String(group.usefulLifeMonths || next.usefulLifeMonths)
                    next.annualDepreciationRate = String(group.annualDepreciationRate ?? next.annualDepreciationRate)
                    if (Number(next.acquisitionCost) > 0 && group.residualRate) next.residualValue = String(round2(Number(next.acquisitionCost) * group.residualRate / 100))
                }
            }
            if (name === 'purchaseDate' && was.postingDate === was.purchaseDate && value >= (minDate || '')) next.postingDate = value
            return next
        })
    }

    const price = round2(fields.acquisitionCost)
    const vendor = vendors.find((entry) => String(entry._id) === String(fields.vendorId))
    // The server works the same out again when the draft is saved.
    const { settings: vatSettings, runs } = useVat()
    const carried = price > 0 && runs(fields.postingDate) ? vatChoice({ product: fields.vatType ? { vatType: fields.vatType, vatCode: fields.vatCode } : null, partner: vendor, area: 'bills', side: 'purchase', settings: vatSettings }) : null
    const vat = carried ? vatOn(price, carried.type, carried.rate) : null
    const claimed = vat && vatSettings.claimInput ? round2(vat.tax * vatSettings.claimShare / 100) : 0
    const keptBack = vat && vendor?.withholdsVat ? vat.tax : 0
    const charged = vat ? round2(vat.gross - keptBack) : price
    const cost = vat ? round2(vat.gross - claimed) : price
    const residual = round2(fields.residualValue)
    const paid = round2(fields.paidAmount)
    const owed = round2(charged - paid)
    const life = Number(fields.usefulLifeMonths)
    const rate = Number(fields.annualDepreciationRate)
    const monthly = cost > 0 ? monthlyOf({ ...fields, acquisitionCost: cost, residualValue: residual, usefulLifeMonths: life, annualDepreciationRate: rate }) : 0
    const choosable = vendors.filter((entry) => entry.status !== 'inactive' || String(entry._id) === String(fields.vendorId))
    const people = employees.filter((person) => !person.dismissalDate || String(person.i_d) === String(fields.custodian))
    const future = fields.postingDate > today() || fields.purchaseDate > today()
    const early = !!minDate && fields.postingDate < minDate
    const problems = [
        !fields.name.trim() && 'the name',
        !(price > 0) && 'what it cost',
        !fields.purchaseDate && 'the date it was bought',
        !fields.postingDate && 'the date it is booked',
    ].filter(Boolean)
    const wrong = [
        residual < 0 || (cost > 0 && residual >= cost) ? 'The residual value has to be less than the cost.' : '',
        !(life >= 1 && life <= 1200) && fields.depreciationMethod === 'straight-line' ? 'Useful life has to be between 1 and 1200 months.' : '',
        fields.depreciationMethod === 'reducing-balance' && !(rate > 0 && rate <= 100) ? 'The yearly rate has to be more than 0 and at most 100 percent.' : '',
        paid < 0 || paid > charged ? `What was paid when it was bought has to be between zero and ${money(charged)}.` : '',
        paid > 0 && !fields.paymentMethod ? 'Choose the payment method the money left from.' : '',
        owed > 0 && !fields.vendorId ? `${money(owed)} is still owed, so choose the vendor it is owed to.` : '',
        fields.postingDate && fields.purchaseDate && fields.postingDate < fields.purchaseDate ? 'It cannot be booked before the date it was bought.' : '',
        future ? 'Dates in the future cannot be used.' : '',
        early ? 'Without backlog access it can only be booked today.' : '',
    ].filter(Boolean)
    const ready = !problems.length && !wrong.length

    const submit = () => {
        setTried(true)
        if (!ready || busy) return
        onSave({ ...fields, ...(costs.on || costLines.length ? { costLines } : {}), _id: start?._id, acquisitionCost: price, residualValue: fields.residualValue === '' ? '' : residual, paidAmount: paid, usefulLifeMonths: life, annualDepreciationRate: rate })
    }
    const addVendor = onAddVendor ? () => onAddVendor({ ...fields, costLines, _id: start?._id }) : undefined

    return (
        <SlideOver
            wide
            className='ast-form'
            title={start?._id ? `Change ${start.name} (${start.assetNo})` : 'New asset'}
            subtitle='Saved as a draft. It goes into the books when it is posted.'
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : 'Save draft'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {!vendors.length ? <div className='ux-message'><Notice title='No vendors yet' action={addVendor ? <Button small onClick={addVendor}>Add a vendor</Button> : null}>An asset bought on credit is owed to a registered vendor. {addVendor ? '' : 'Ask someone with Customers and Vendors access to add one.'}</Notice></div> : null}

            <h3 className='ast-heading'>The asset</h3>
            <div className='ast-fields'>
                <Field label='Name'><input value={fields.name} maxLength={120} onChange={set('name')} /></Field>
                <Field label='Group' hint={groups.length ? 'Sets how it depreciates and the accounts it posts to.' : onAddGroup ? 'No groups yet. Add one to share depreciation rules.' : 'No groups yet.'}>
                    <select value={fields.groupId} onChange={set('groupId')}>
                        <option value=''>No group</option>
                        {groups.map((group) => <option key={group._id} value={group._id}>{group.name}</option>)}
                    </select>
                </Field>
                <Field label='Serial number' hint='Optional. Two assets in use cannot share one.'><input value={fields.serialNo} maxLength={80} onChange={set('serialNo')} /></Field>
                <Field label='Where it is'>
                    <input list='ast-places' value={fields.location} maxLength={80} onChange={set('location')} />
                </Field>
                <datalist id='ast-places'>{places.map((place) => <option key={place} value={place} />)}</datalist>
                <Field label='Looked after by'>
                    <select value={fields.custodian} onChange={set('custodian')}>
                        <option value=''>No one in particular</option>
                        {people.map((person) => <option key={person.i_d} value={person.i_d}>{`${person.firstName || ''} ${person.lastName || ''}`.trim()} ({person.i_d}){person.position ? `, ${person.position}` : ''}</option>)}
                    </select>
                </Field>
                <Field label='Bought from' hint={addVendor ? 'Not on the list? Press New vendor below.' : 'A registered vendor.'}>
                    <select value={fields.vendorId} onChange={set('vendorId')}>
                        <option value=''>{owed > 0 ? 'Choose a vendor' : 'No vendor'}</option>
                        {choosable.map((entry) => <option key={entry._id} value={entry._id}>{entry.name || 'No name'}{entry.vendorNo ? ` (${entry.vendorNo})` : ''}{entry.status === 'inactive' ? ', no longer used' : ''}</option>)}
                        {fields.vendorId && !vendor && vendors.length ? <option value={fields.vendorId}>{start?.supplier || 'A vendor'} (no longer registered)</option> : null}
                    </select>
                </Field>
                <Field label='Description' wide><textarea rows={2} value={fields.description} maxLength={1000} onChange={set('description')} /></Field>
            </div>
            {addVendor || onAddGroup ? (
                <div className='ast-more'>
                    {addVendor ? <Button small onClick={addVendor}>New vendor</Button> : null}
                    {onAddGroup ? <Button small onClick={onAddGroup}>New group</Button> : null}
                </div>
            ) : null}

            <h3 className='ast-heading'>Cost and payment</h3>
            <div className='ast-fields'>
                <Field label='Date bought'><input type='date' value={fields.purchaseDate} max={today()} onChange={set('purchaseDate')} /></Field>
                <Field label='Date booked' hint='The day it goes into the books. Depreciation starts the month after.'><input type='date' value={fields.postingDate} min={minDate || fields.purchaseDate || undefined} max={today()} onChange={set('postingDate')} /></Field>
                <Field label={vat ? 'Price' : 'Cost'}><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(fields.acquisitionCost)} onChange={set('acquisitionCost')} /></Field>
                {runs(fields.postingDate) ? <VatSelect value={fields.vatType} first={`Usual: ${VAT_SHORT[vatSettings.areas.bills]}`} hint='As the vendor&apos;s invoice shows it. Land and buildings are exempt.' onChange={(vatType) => setFields((was) => ({ ...was, vatType }))} /> : null}
                {runs(fields.postingDate) && fields.vatType ? <VatRate settings={vatSettings} type={fields.vatType} value={fields.vatCode} onChange={(vatCode) => setFields((was) => ({ ...was, vatCode }))} /> : null}
                <Field label='Paid when bought' hint='The rest is owed to the vendor and is paid later from the asset.'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(fields.paidAmount)} onChange={set('paidAmount')} /></Field>
                <Field label='Paid from'>
                    <select value={fields.paymentMethod} onChange={set('paymentMethod')} disabled={!(paid > 0)}>
                        <option value=''>{paid > 0 ? 'Choose a payment method' : 'Nothing paid yet'}</option>
                        {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                    </select>
                </Field>
            </div>
            {vat?.tax ? <VatFigures vat={{ ...vat, lines: [{ type: 'standard', rate: carried.rate, net: vat.net, tax: vat.tax }] }} withheld={keptBack} /> : null}
            {claimed ? <p className='ux-note ast-note'>{money(claimed)} of VAT is claimed back, so the asset goes into the books at {money(cost)} and only that depreciates.</p> : null}
            {price > 0 && paid < charged ? <p className='ux-note ast-note'>{money(owed)} will be owed to {vendor ? vendor.name : 'the vendor'} once it is posted.</p> : null}
            {price > 0 && paid !== charged ? <div className='ast-more'><Button small onClick={() => setFields((was) => ({ ...was, paidAmount: String(charged) }))}>{`Paid in full, ${money(charged)}`}</Button></div> : null}

            <CostLineFields costs={costs} value={costLines} onChange={setCostLines} disabled={busy} note='Its depreciation follows these too.' />

            <h3 className='ast-heading'>Depreciation</h3>
            <div className='ast-fields'>
                <Field label='Method' hint={METHODS.find((method) => method.key === fields.depreciationMethod)?.note}>
                    <select value={fields.depreciationMethod} onChange={set('depreciationMethod')}>
                        {METHODS.map((method) => <option key={method.key} value={method.key}>{method.label}</option>)}
                    </select>
                </Field>
                {fields.depreciationMethod === 'straight-line' ? <Field label='Useful life, in months'><input type='number' min='1' max='1200' step='1' value={twoDp(fields.usefulLifeMonths)} onChange={set('usefulLifeMonths')} /></Field> : null}
                {fields.depreciationMethod === 'reducing-balance' ? <Field label='Yearly rate, percent'><input type='number' min='0' max='100' step='any' value={twoDp(fields.annualDepreciationRate)} onChange={set('annualDepreciationRate')} /></Field> : null}
                <Field label='Residual value' hint='What it should still be worth at the end. Depreciation stops there.'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(fields.residualValue)} placeholder='0' onChange={set('residualValue')} /></Field>
            </div>
            {cost > 0 ? (
                <div className='ux-stats is-headline ast-totals'>
                    <Stat label='Cost' value={money(cost)} note={claimed ? 'After VAT claimed back' : undefined} />
                    <Stat label='Owed to vendor' value={money(Math.max(owed, 0))} />
                    <Stat label='Each month' value={monthly > 0 ? money(monthly) : '-'} note={monthly > 0 ? 'Depreciation, as worked out now' : fields.depreciationMethod === 'manual' ? 'Entered each month' : 'Not depreciated'} />
                </div>
            ) : null}
            {tried && problems.length ? <p className='ast-error' role='alert'>Still needed: {problems.join(', ')}.</p> : null}
            {tried && wrong.length ? wrong.map((text) => <p key={text} className='ast-error' role='alert'>{text}</p>) : null}
        </SlideOver>
    )
}

export default AssetForm
