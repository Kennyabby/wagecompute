import { useContext, useState } from 'react'
import { IoAdd, IoClose } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Check, Dialog, Field, SlideOver } from '../Shared/ui/kit'
import { nameAndId, naira, newKey, Problem, qty } from '../Shared/modulePage'
import { CostLineFields } from '../Shared/costLines'
import { sendPhoto, SignaturePad } from '../Shared/proof'
import { METER, titled } from './careWords'

/** Sends a form once, says why it was refused, and closes when it worked. */
const useForm = (first, page, path, onDone) => {
    const [form, setForm] = useState(first)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const bind = (name) => ({ value: form[name], onChange: (e) => set({ [name]: e.target.value }) })
    const save = async (body) => {
        setBusy('Saving...'); setProblem('')
        const resp = await page.send(path, body, { quiet: true })
        setBusy('')
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    return { form, set, bind, save, problem, setProblem, busy, setBusy }
}
const Foot = ({ onClose, busy, label, off }) => <><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={!!busy || off}>{busy || label}</Button></>
const AssetPick = ({ data, locked, ...rest }) => <Field label='Asset'><select required disabled={locked} {...rest}><option value=''>Choose the asset</option>{data.assets.filter((a) => a.inUse).map((a) => <option key={a._id} value={a._id}>{`${a.name} (${a.assetNo})`}</option>)}</select></Field>
const Condition = ({ data, ...rest }) => <Field label='Condition'><select required {...rest}><option value=''>Choose</option>{data.conditions.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>

/** A signature and a photo, and the photo sent once however often Save is pressed. */
const useProof = (setBusy, setProblem) => {
    const { server, company } = useContext(ContextProvider)
    const [signature, setSignature] = useState('')
    const [photo, setPhoto] = useState(null)
    const [sent, setSent] = useState(null)
    const ready = async () => {
        if (!photo || sent) return { signature, ...(sent ? { photo: { imgId: sent.imgId } } : {}) }
        setProblem(''); setBusy('Sending the photo...')
        const resp = await sendPhoto(photo, 'Asset handovers', 'AssetCustody', { company, server })
        setBusy('')
        if (!resp.imgId) { setProblem(resp.mess); return null }
        setSent(resp)
        return { signature, photo: { imgId: resp.imgId } }
    }
    const fields = (
        <fieldset className='mp-box'>
            <legend>Signature and photo</legend>
            <SignaturePad onChange={setSignature} />
            <Field label='Photo' hint={photo ? photo.name : 'Take one that shows the condition.'}><input type='file' accept='image/*,.heic,.heif' onChange={(e) => { setPhoto(e.target.files?.[0] || null); setSent(null) }} /></Field>
        </fieldset>
    )
    return { ready, fields }
}

export const HandoverForm = ({ asset, data, page, onClose }) => {
    const [key] = useState(newKey)
    const f = useForm({ assetId: asset?._id || '', kind: 'person', id: '', name: '', day: data.today, condition: '', note: '', receivedBy: '' }, page, 'custody/handover', onClose)
    const proof = useProof(f.setBusy, f.setProblem)
    const { form, set, bind } = f
    const has = data.custody.find((c) => c.live && c.assetId === form.assetId)
    const submit = async () => { const p = await proof.ready(); if (p) f.save({ key, assetId: form.assetId, holder: { kind: form.kind, id: form.id, name: form.name }, day: form.day, condition: form.condition, note: form.note, receivedBy: form.receivedBy, ...p }) }
    return (
        <Dialog wide className='mp-tall' title='Hand over an asset' onClose={onClose} onSubmit={submit} footer={<Foot onClose={onClose} busy={f.busy} label='Save the handover' off={!form.assetId || !(form.kind === 'place' ? form.name.trim() : form.id)} />}>
            <Problem>{f.problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <AssetPick data={data} locked={!!asset} {...bind('assetId')} />
                    <Field label='Going to'><select value={form.kind} onChange={(e) => set({ kind: e.target.value, id: '', name: '' })}><option value='person'>A person</option><option value='place'>A place or site</option><option value='vehicle'>A vehicle or another asset</option></select></Field>
                    {form.kind === 'person' ? <Field label='Person'><select required {...bind('id')}><option value=''>Choose someone</option>{data.employees.map((p) => <option key={p.id} value={p.id}>{nameAndId(p.name, p.id)}</option>)}</select></Field> : null}
                    {form.kind === 'place' ? <Field label='Place'><input required list='care-places' maxLength={80} {...bind('name')} /></Field> : null}
                    {form.kind === 'vehicle' ? <Field label='Vehicle'><select required {...bind('id')}><option value=''>Choose the vehicle</option>{data.assets.filter((a) => a.inUse && a._id !== form.assetId).map((a) => <option key={a._id} value={a._id}>{`${a.name} (${a.assetNo})`}</option>)}</select></Field> : null}
                    <Field label='Date'><input required type='date' max={data.today} min={has?.day} {...bind('day')} /></Field>
                    <Condition data={data} {...bind('condition')} />
                    <Field label='Received by' hint={form.kind === 'person' ? 'Empty uses their name.' : 'Who took it there.'}><input required={form.kind !== 'person'} maxLength={120} {...bind('receivedBy')} /></Field>
                    <Field label='Note' wide><input maxLength={500} {...bind('note')} /></Field>
                </div>
                <datalist id='care-places'>{data.places.map((p) => <option key={p} value={p} />)}</datalist>
                {has ? <p className='ux-note'>{`${has.holder.name} has had it since ${has.day}. Saving this ends that on the date above.`}</p> : null}
                {proof.fields}
            </div>
        </Dialog>
    )
}

export const ReturnForm = ({ custody, data, page, onClose }) => {
    const f = useForm({ day: data.today, condition: '', place: '', note: '' }, page, 'custody/return', onClose)
    const proof = useProof(f.setBusy, f.setProblem)
    const submit = async () => { const p = await proof.ready(); if (p) f.save({ id: custody._id, ...f.form, ...p }) }
    return (
        <Dialog wide className='mp-tall' title={`Take back ${titled(custody)}`} onClose={onClose} onSubmit={submit} footer={<Foot onClose={onClose} busy={f.busy} label='Save the return' />}>
            <Problem>{f.problem}</Problem>
            <div className='mp-form'>
                <p>{`${custody.holder.name} has had it since ${custody.day}. It was ${custody.condition.toLowerCase()} then.`}</p>
                <div className='ux-grid'>
                    <Field label='Date'><input required type='date' min={custody.day} max={data.today} {...f.bind('day')} /></Field>
                    <Condition data={data} {...f.bind('condition')} />
                    <Field label='Where it goes now'><input list='care-places' maxLength={80} {...f.bind('place')} /></Field>
                    <Field label='Note' wide><input maxLength={500} {...f.bind('note')} /></Field>
                </div>
                <datalist id='care-places'>{data.places.map((p) => <option key={p} value={p} />)}</datalist>
                {proof.fields}
            </div>
        </Dialog>
    )
}

export const ReadingForm = ({ asset, data, page, onClose }) => {
    const f = useForm({ assetId: asset?._id || '', meter: asset?.meters.hours && !asset.meters.km ? 'hours' : 'km', value: '', day: data.today, replaced: false, oldValue: '', note: '' }, page, 'readings/save', onClose)
    const { form, set, bind } = f
    const last = data.assets.find((a) => a._id === form.assetId)?.meters[form.meter]
    return (
        <Dialog wide title='Record a meter reading' onClose={onClose} onSubmit={() => f.save(form)} footer={<Foot onClose={onClose} busy={f.busy} label='Save the reading' />}>
            <Problem>{f.problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <AssetPick data={data} locked={!!asset} {...bind('assetId')} />
                    <Field label='Meter'><select {...bind('meter')}><option value='km'>Kilometres</option><option value='hours'>Hours</option></select></Field>
                    <Field label='It reads' hint={last ? `Last time ${qty(last.value)} on ${last.day}.` : 'The first reading of this meter.'}><input required type='number' inputMode='decimal' min='0' step='any' {...bind('value')} /></Field>
                    <Field label='Date'><input required type='date' max={data.today} {...bind('day')} /></Field>
                    <Field label='Note' wide><input maxLength={300} {...bind('note')} /></Field>
                </div>
                {last ? <Check label='Meter replaced' note='The new one started again, so it may read less.' checked={form.replaced} onChange={(e) => set({ replaced: e.target.checked })} /> : null}
                {form.replaced ? <Field label='Last figure on the old meter'><input required type='number' inputMode='decimal' min='0' step='any' {...bind('oldValue')} /></Field> : null}
            </div>
        </Dialog>
    )
}

export const PlanForm = ({ plan, asset, data, page, onClose }) => {
    const f = useForm({ assetId: plan?.assetId || asset?._id || '', name: plan?.name || '', by: plan?.months ? 'months' : plan?.days ? 'days' : plan ? '' : 'months', often: String(plan?.months || plan?.days || (plan ? '' : 3)), meter: plan?.meter || '', everyMeter: String(plan?.everyMeter || ''), lastDay: plan?.lastDay || data.today, lastTotal: plan?.meter ? String(plan.lastTotal) : '', warnDays: String(plan?.warnDays ?? 7), warnMeter: String(plan?.warnMeter || ''), status: plan?.status || 'active', notes: plan?.notes || '' }, page, 'plans/save', onClose)
    const { form, set, bind } = f
    const submit = () => f.save({ ...(plan ? { id: plan._id } : {}), assetId: form.assetId, name: form.name, months: form.by === 'months' ? form.often : 0, days: form.by === 'days' ? form.often : 0, meter: form.meter, everyMeter: form.everyMeter, lastDay: form.lastDay, lastTotal: form.lastTotal, warnDays: form.by ? form.warnDays : 0, warnMeter: form.warnMeter, status: form.status, notes: form.notes })
    return (
        <Dialog wide title={plan ? `Change ${plan.name}` : 'New service plan'} onClose={onClose} onSubmit={submit} footer={<Foot onClose={onClose} busy={f.busy} label='Save the plan' off={!form.by && !form.meter} />}>
            <Problem>{f.problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <AssetPick data={data} locked={!!(plan || asset)} {...bind('assetId')} />
                    <Field label='What is done'><input required maxLength={100} placeholder='Oil change' {...bind('name')} /></Field>
                    <Field label='By date'><select {...bind('by')}><option value='months'>Every so many months</option><option value='days'>Every so many days</option><option value=''>Not by date</option></select></Field>
                    {form.by ? <Field label={form.by === 'months' ? 'Months between' : 'Days between'}><input required type='number' min='1' step='1' {...bind('often')} /></Field> : null}
                    <Field label='By meter' hint={form.by && form.meter ? 'Whichever comes first.' : undefined}><select {...bind('meter')}><option value=''>Not by meter</option><option value='km'>Kilometres</option><option value='hours'>Hours</option></select></Field>
                    {form.meter ? <Field label={`${METER[form.meter]} between`}><input required type='number' min='0.01' step='any' {...bind('everyMeter')} /></Field> : null}
                    <Field label='Last done on'><input required type='date' max={data.today} {...bind('lastDay')} /></Field>
                    {form.meter ? <Field label='Meter at that time' hint='Empty takes the nearest reading before that day.'><input type='number' min='0' step='any' {...bind('lastTotal')} /></Field> : null}
                    {form.by ? <Field label='Show as due soon, days before'><input type='number' min='0' max='365' step='1' {...bind('warnDays')} /></Field> : null}
                    {form.meter ? <Field label={`Show as due soon, ${METER[form.meter]} before`}><input type='number' min='0' step='any' {...bind('warnMeter')} /></Field> : null}
                    <Field label='Notes' wide><textarea rows={2} maxLength={1000} {...bind('notes')} /></Field>
                </div>
                {plan ? <Check label='Running' note='Untick to stop it. Its history stays.' checked={form.status !== 'stopped'} onChange={(e) => set({ status: e.target.checked ? 'active' : 'stopped' })} /> : null}
            </div>
        </Dialog>
    )
}

export const JobForm = ({ job, plan, asset, data, page, costs, onClose, onDone }) => {
    const [key] = useState(newKey)
    const own = data.assets.find((a) => a._id === (job?.assetId || plan?.assetId || asset?._id))
    const place = data.stockPlaces.length === 1 ? data.stockPlaces[0] : ''
    const f = useForm({ assetId: own?._id || '', title: job?.title || plan?.name || '', kind: job?.kind || (plan ? 'service' : 'repair'), dueDay: job?.dueDay || (plan?.due.day > data.today ? plan.due.day : ''), assignedTo: job?.assignedTo || '', notes: job?.notes || plan?.notes || '', costLines: job?.costLines || own?.costLines || [], parts: (job?.parts || []).map((p) => ({ productId: p.productId, quantity: String(p.quantity), location: p.location })), labour: (job?.labour || []).map((l) => ({ employeeId: l.employeeId, hours: String(l.hours), rate: String(l.rate || '') })) }, page, 'jobs/save', (resp) => onDone(resp.id))
    const { form, set, bind } = f
    const edit = (list, at, next) => set({ [list]: form[list].map((x, i) => (i === at ? { ...x, ...next } : x)) })
    const off = (list, at) => set({ [list]: form[list].filter((_, i) => i !== at) })
    const priced = (p) => (Number(p.quantity) || 0) * (data.products.find((x) => x.id === p.productId)?.cost || 0)
    const guess = form.parts.reduce((n, p) => n + priced(p), 0) + form.labour.reduce((n, l) => n + (Number(l.hours) || 0) * (Number(l.rate) || 0), 0)
    const submit = () => f.save({ ...(job ? { id: job._id } : { key, ...(plan ? { planId: plan._id } : { assetId: form.assetId }) }), title: form.title, kind: form.kind, dueDay: form.dueDay, assignedTo: form.assignedTo, notes: form.notes, costLines: form.costLines, parts: form.parts.filter((p) => p.productId), labour: form.labour.filter((l) => l.employeeId) })
    return (
        <SlideOver wide title={job ? `Change ${job.jobNo}` : 'New work order'} subtitle={own ? `${own.name} (${own.assetNo})` : 'What has to be done, and with what.'} onClose={onClose} footer={<><span className='ux-push'>About <strong>{naira(guess)}</strong> before bills</span><Button onClick={onClose}>Cancel</Button><Button variant='primary' disabled={!!f.busy || !form.title.trim() || !form.assetId} onClick={submit}>{f.busy || 'Save the work order'}</Button></>}>
            <Problem>{f.problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <AssetPick data={data} locked={!!own} {...bind('assetId')} />
                    <Field label='What has to be done'><input maxLength={120} {...bind('title')} /></Field>
                    <Field label='Kind'><select {...bind('kind')}><option value='repair'>Repair</option><option value='service'>Service</option><option value='inspection'>Inspection</option></select></Field>
                    <Field label='Due'><input type='date' {...bind('dueDay')} /></Field>
                    <Field label='Who does it'><select {...bind('assignedTo')}><option value=''>Nobody yet, or a contractor</option>{data.employees.map((p) => <option key={p.id} value={p.id}>{nameAndId(p.name, p.id)}</option>)}</select></Field>
                    <Field label='Notes' wide><textarea rows={2} maxLength={2000} {...bind('notes')} /></Field>
                </div>
                <CostLineFields costs={costs} value={form.costLines} onChange={(costLines) => set({ costLines })} note='Its parts and new bills are charged here.' />
                <fieldset className='mp-box'>
                    <legend>Parts from stock</legend>
                    {form.parts.map((p, at) => (
                        <div key={at} className='mp-line mp-line-3'>
                            <Field label='Part'><select value={p.productId} onChange={(e) => edit('parts', at, { productId: e.target.value })}><option value=''>Choose a product</option>{data.products.map((x) => <option key={x.id} value={x.id}>{nameAndId(x.name, x.id)}</option>)}</select></Field>
                            <Field label={`Quantity${p.productId ? `, ${data.products.find((x) => x.id === p.productId)?.unit || 'units'}` : ''}`}><input type='number' inputMode='decimal' min='0' step='any' value={p.quantity} onChange={(e) => edit('parts', at, { quantity: e.target.value })} /></Field>
                            <Field label='Taken from'><select value={p.location} onChange={(e) => edit('parts', at, { location: e.target.value })}><option value=''>Choose</option>{data.stockPlaces.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
                            <Button iconOnly variant='quiet' aria-label={`Take part ${at + 1} off`} onClick={() => off('parts', at)}><IoClose /></Button>
                        </div>
                    ))}
                    <p className='ux-note'>They leave stock on the day the work is finished.</p>
                    <div><Button small disabled={form.parts.length >= 100} onClick={() => set({ parts: [...form.parts, { productId: '', quantity: '1', location: place }] })}><IoAdd /> Add a part</Button></div>
                </fieldset>
                <fieldset className='mp-box'>
                    <legend>Our own staff</legend>
                    {form.labour.map((l, at) => (
                        <div key={at} className='mp-line mp-line-3'>
                            <Field label='Person'><select value={l.employeeId} onChange={(e) => edit('labour', at, { employeeId: e.target.value })}><option value=''>Choose someone</option>{data.employees.map((p) => <option key={p.id} value={p.id}>{nameAndId(p.name, p.id)}</option>)}</select></Field>
                            <Field label='Hours'><input type='number' inputMode='decimal' min='0' step='any' value={l.hours} onChange={(e) => edit('labour', at, { hours: e.target.value })} /></Field>
                            <Field label='Cost an hour'><input type='number' inputMode='decimal' min='0' step='any' value={l.rate} onChange={(e) => edit('labour', at, { rate: e.target.value })} /></Field>
                            <Button iconOnly variant='quiet' aria-label={`Take person ${at + 1} off`} onClick={() => off('labour', at)}><IoClose /></Button>
                        </div>
                    ))}
                    <p className='ux-note'>Counted in what the asset costs. Nothing is posted, because Payroll already pays them.</p>
                    <div><Button small disabled={form.labour.length >= 50} onClick={() => set({ labour: [...form.labour, { employeeId: '', hours: '', rate: '' }] })}><IoAdd /> Add a person</Button></div>
                </fieldset>
            </div>
        </SlideOver>
    )
}
