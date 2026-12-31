import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, Field } from '../Shared/ui/kit'
import { sendPhoto, SignaturePad } from '../Shared/proof'
import { naira, newKey, Problem, qty } from '../Shared/modulePage'

// What the driver records at one stop: who took the goods, a signature or a
// photo, what came back and why, and what was paid.

const StopForm = ({ run, stop, data, page, onClose }) => {
    const { server, company } = useContext(ContextProvider)
    const [form, setForm] = useState({ result: '', reason: '', recipient: '', signature: '', back: {}, amount: '', method: '', reference: '' })
    const [photo, setPhoto] = useState(null)
    const [sent, setSent] = useState(null)
    const [key] = useState(newKey)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const failed = form.result === 'failed'
    const part = form.result === 'part'
    const mayPay = !failed && form.result && (stop.owed > 0)

    const save = async () => {
        setProblem('')
        let proof = sent
        if (!failed && photo && !proof) {
            setBusy('Sending the photo...')
            proof = await sendPhoto(photo, 'Delivery proof', 'DeliveryRuns', { company, server })
            if (!proof.imgId) { setBusy(''); setProblem(proof.mess); return }
            setSent(proof)
        }
        setBusy('Saving...')
        const resp = await page.send('stops/record', {
            id: run._id, stopId: stop.id, key, result: failed ? 'failed' : 'delivered', reason: failed || part ? form.reason : '', recipient: form.recipient, signature: failed ? '' : form.signature,
            ...(proof && !failed ? { photo: { imgId: proof.imgId } } : {}),
            back: part ? stop.lines.map((l) => ({ at: l.at, quantity: form.back[l.at] || 0 })) : [],
            ...(mayPay && Number(form.amount) > 0 ? { collected: { amount: form.amount, method: form.method, reference: form.reference } } : {}),
        }, { quiet: true })
        setBusy('')
        if (!resp.ok) { setProblem(resp.mess); return }
        onClose()
    }
    return (
        <Dialog wide className='mp-tall' title={`${stop.no}, ${stop.customerName || 'no name'}`} onClose={onClose} onSubmit={save} footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={!!busy || !form.result}>{busy || 'Save'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <Field label='What happened'>
                    <select value={form.result} onChange={(e) => set({ result: e.target.value })}>
                        <option value=''>Choose</option><option value='delivered'>Everything was delivered</option><option value='part'>Some of it came back</option><option value='failed'>Nothing was delivered</option>
                    </select>
                </Field>
                {part ? stop.lines.map((l) => <Field key={l.at} label={`${l.name} coming back`} hint={`Out of ${qty(l.quantity)}.`}><input type='number' inputMode='decimal' min='0' max={l.quantity} step='any' value={form.back[l.at] ?? ''} onChange={(e) => set({ back: { ...form.back, [l.at]: e.target.value } })} /></Field>) : null}
                {part || failed ? <Field label='Why'><select required value={form.reason} onChange={(e) => set({ reason: e.target.value })}><option value=''>Choose why</option>{data.reasons.map((r) => <option key={r} value={r}>{r}</option>)}</select></Field> : null}
                {form.result && !failed ? (
                    <>
                        <Field label='Who took the goods'><input required maxLength={120} value={form.recipient} onChange={(e) => set({ recipient: e.target.value })} /></Field>
                        <fieldset className='mp-box'>
                            <legend>Proof: a signature, a photo, or both</legend>
                            <SignaturePad onChange={(signature) => set({ signature })} />
                            <Field label='Photo' hint={photo ? photo.name : 'Take one of the goods where they were left.'}><input type='file' accept='image/*,.heic,.heif' onChange={(e) => { setPhoto(e.target.files?.[0] || null); setSent(null) }} /></Field>
                        </fieldset>
                    </>
                ) : null}
                {mayPay ? (
                    <fieldset className='mp-box'>
                        <legend>{`Money collected, ${naira(stop.owed)} owed`}</legend>
                        <div className='ux-grid'>
                            <Field label='Amount' hint='Leave empty if nothing was paid.'><input type='number' inputMode='decimal' min='0' step='any' value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
                            {Number(form.amount) > 0 ? <><Field label='Paid by'><select required value={form.method} onChange={(e) => set({ method: e.target.value })}><option value=''>Choose</option>{data.methods.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
                                <Field label='Reference' hint='For a transfer or card.'><input maxLength={120} value={form.reference} onChange={(e) => set({ reference: e.target.value })} /></Field></> : null}
                        </div>
                    </fieldset>
                ) : null}
            </div>
        </Dialog>
    )
}

export default StopForm
