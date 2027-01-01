import { useState } from 'react'
import { Button, Field, Notice, SlideOver, Switch } from '../Shared/ui/kit'
import { PARTNERS, nameOf } from './partnerFields'
import { twoDp } from '../../Resources/twoDp'
import { VatSelect, useVat } from '../Shared/vat'

const FIRST = { name: '', type: '', contactPerson: '', email: '', phone: '', taxId: '', paymentTermsDays: '30', address: '', notes: '', vatType: '' }

/**
 * A new customer or vendor, or one changed. Everything shown is sent, so a
 * field emptied here is emptied on the record. When the server finds one with
 * nearly the same name, it is offered instead of making a second.
 */
const PartnerForm = ({ kind, partner = null, asked = '', busy, problem, twin, onSave, onUseTwin, onOpenTwin, onClose }) => {
    const words = PARTNERS[kind]
    const [fields, setFields] = useState(() => (partner
        ? { ...FIRST, ...Object.fromEntries(Object.keys(FIRST).map((key) => [key, partner[key] === undefined || partner[key] === null ? FIRST[key] : String(partner[key])])) }
        : FIRST))
    // Saved before VAT was set up, they follow each product.
    const { on: vatOn } = useVat()
    const [withholdsVat, setWithholdsVat] = useState(partner?.withholdsVat === true)
    const vatType = fields.vatType || (partner ? 'product' : '')
    const [active, setActive] = useState(partner ? partner.status !== 'inactive' : true)
    const [tried, setTried] = useState(false)
    const set = (name) => (event) => setFields((was) => ({ ...was, [name]: event.target.value }))

    const terms = fields.paymentTermsDays === '' ? 0 : Number(fields.paymentTermsDays)
    const badTerms = !Number.isInteger(terms) || terms < 0 || terms > 365
    const badEmail = !!fields.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())
    const ready = !!fields.name.trim() && !badTerms && !badEmail && !!vatType

    const submit = () => {
        setTried(true)
        if (!ready || busy) return
        const clean = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value).trim()]))
        onSave({ ...(partner ? { _id: partner._id, status: active ? 'active' : 'inactive' } : {}), ...clean, paymentTermsDays: terms, vatType, withholdsVat })
    }

    const twinName = twin ? nameOf(twin.name, twin[words.number]) : ''
    return (
        <SlideOver
            className='bpx-form'
            title={partner ? `Change ${partner.name}` : `New ${words.noun}`}
            subtitle={partner ? `${words.title} ${partner[words.number] || ''}`.trim() : asked ? `Saved, it is chosen on the ${asked} you were writing.` : `The ${words.noun} gets its number when it is saved.`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : partner ? 'Save changes' : asked ? `Save and go back to ${asked}` : `Save ${words.noun}`}</Button>
                </>
            )}
        >
            {twin ? (
                <div className='ux-message'>
                    <Notice
                        tone='warn'
                        title={`${twinName} is already a ${words.noun}`}
                        action={(
                            <span className='bpx-buttons'>
                                {onUseTwin ? <Button small variant='primary' onClick={onUseTwin}>Use {twin.name}</Button> : null}
                                {onOpenTwin ? <Button small onClick={onOpenTwin}>Open {twin.name}</Button> : null}
                            </span>
                        )}
                    >
                        Their name is nearly the same. Use them, or give this {words.noun} a name that tells the two apart.
                    </Notice>
                </div>
            ) : problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}

            <div className='bpx-fields'>
                <Field label='Name' wide hint={tried && !fields.name.trim() ? `Enter the ${words.noun}'s name.` : 'As it should read on documents.'}>
                    <input value={fields.name} maxLength={120} autoFocus onChange={set('name')} />
                </Field>
                <Field label='Type' hint={kind === 'vendor' ? 'For example supplier, contractor, landlord.' : 'For example corporate, distributor, school.'}>
                    <input value={fields.type} maxLength={60} onChange={set('type')} />
                </Field>
                <Field label='Contact person'>
                    <input value={fields.contactPerson} maxLength={120} onChange={set('contactPerson')} />
                </Field>
                <Field label='Phone'>
                    <input type='tel' value={fields.phone} maxLength={40} onChange={set('phone')} />
                </Field>
                <Field label='Email' hint={badEmail ? 'That email address does not look right.' : undefined}>
                    <input type='email' value={fields.email} maxLength={120} onChange={set('email')} />
                </Field>
                <Field label='Tax ID' hint='Their TIN, if they have one.'>
                    <input value={fields.taxId} maxLength={40} onChange={set('taxId')} />
                </Field>
                <VatSelect
                    value={vatType}
                    extra={[['product', kind === 'vendor' ? 'As each product or bill is set' : 'As each product is set']]}
                    hint={!vatType ? (tried ? 'Choose how VAT works for them.' : 'Required. Most follow each product.') : ['zero', 'exempt'].includes(vatType) ? `Nothing ${kind === 'vendor' ? 'they sell you' : 'sold to them'} carries VAT.` : vatType === 'product' ? undefined : 'Used instead of the product\'s own choice, except for zero rated and exempt products.'}
                    onChange={(next) => setFields((was) => ({ ...was, vatType: next }))}
                />
                <Field label='Payment terms, in days' hint={badTerms ? 'A whole number from 0 to 365.' : `Due dates on ${kind === 'vendor' ? 'bills' : 'quotes, orders and invoices'} are set this many days after the document date.`}>
                    <input type='number' min='0' max='365' step='1' inputMode='numeric' value={twoDp(fields.paymentTermsDays)} onChange={set('paymentTermsDays')} />
                </Field>
                <Field label='Address' wide>
                    <textarea rows={2} value={fields.address} maxLength={400} onChange={set('address')} />
                </Field>
                <Field label='Notes' wide>
                    <textarea rows={3} value={fields.notes} maxLength={1000} onChange={set('notes')} />
                </Field>
            </div>
            {vatOn || withholdsVat ? (
                <Switch
                    label={kind === 'vendor' ? 'Keep back the VAT on their bills' : 'They keep back the VAT on our invoices'}
                    hint={kind === 'vendor' ? 'For vendors with no Nigerian tax ID, or where your business has been appointed to withhold VAT. They are paid without it, and it is due to the tax office by the 14th.' : 'Ministries, government agencies and other appointed buyers pay the VAT to the tax office themselves. It is taken off what you pay over.'}
                    checked={withholdsVat}
                    onChange={(event) => setWithholdsVat(event.target.checked)}
                />
            ) : null}
            {partner ? (
                <Switch
                    label={`Still a ${words.noun} we use`}
                    hint={active ? `Offered for new ${kind === 'vendor' ? 'purchases, expenses and bills' : 'quotes, orders and invoices'}.` : `Not offered for new work. Their records stay as they are, and what is owed can still be settled.`}
                    checked={active}
                    onChange={(event) => setActive(event.target.checked)}
                />
            ) : null}
        </SlideOver>
    )
}

export default PartnerForm
