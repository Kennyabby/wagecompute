import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Dialog, Field } from '../Shared/ui/kit'
import { naira, newKey, Problem, qty } from '../Shared/modulePage'

// What the driver records at one stop: who took the goods, a signature or a
// photo, what came back and why, and what was paid.

const isHeic = (file) => /heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')

/** Signs with a finger, a pen or the mouse. Gives a small PNG, or '' when empty. */
const SignaturePad = ({ onChange }) => {
    const ref = useRef(null)
    const last = useRef(null)
    useEffect(() => {
        const canvas = ref.current
        // Drawn at the size it is shown, so a line lands under the finger.
        canvas.width = Math.min(canvas.clientWidth || 320, 640)
        canvas.height = canvas.clientHeight || 170
    }, [])
    const spot = (e) => {
        const box = ref.current.getBoundingClientRect()
        return [(e.clientX - box.left) * (ref.current.width / (box.width || 1)), (e.clientY - box.top) * (ref.current.height / (box.height || 1))]
    }
    const down = (e) => { ref.current.setPointerCapture?.(e.pointerId); last.current = spot(e) }
    const move = (e) => {
        if (!last.current) return
        const pen = ref.current.getContext('2d')
        const next = spot(e)
        pen.lineWidth = 2.2; pen.lineCap = 'round'; pen.strokeStyle = '#111'
        pen.beginPath(); pen.moveTo(...last.current); pen.lineTo(...next); pen.stroke()
        last.current = next
        ref.current.dataset.signed = 'yes'
    }
    const up = () => { if (last.current && ref.current.dataset.signed) onChange(ref.current.toDataURL('image/png')); last.current = null }
    const clear = () => { ref.current.getContext('2d').clearRect(0, 0, ref.current.width, ref.current.height); delete ref.current.dataset.signed; onChange('') }
    return (
        <div>
            <canvas ref={ref} className='mp-sign' role='img' aria-label='Sign here' onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            <Button small variant='quiet' onClick={clear}>Clear the signature</Button>
        </div>
    )
}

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
            let blob = photo
            if (isHeic(photo)) {
                try {
                    const { default: heic2any } = await import('heic2any')
                    blob = await heic2any({ blob: photo, toType: 'image/jpeg', quality: 0.8 })
                } catch { setBusy(''); setProblem('That photo could not be read. Take it again.'); return }
            }
            proof = await uploadFile(blob, `${company}/Delivery proof`, Date.now(), company, 'DeliveryRuns', server).catch(() => null)
            if (!proof?.imgId) { setBusy(''); setProblem(proof?.mess || 'The photo could not be sent. Check the signal and press Save again. Nothing you typed is lost.'); return }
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
