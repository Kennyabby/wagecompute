import { useEffect, useRef } from 'react'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button } from './ui/kit'
import './modulePage.css'

// A signature and a photo, taken when goods or an asset change hands.

const isHeic = (file) => /heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')

/** Signs with a finger, a pen or the mouse. Gives a small PNG, or '' when empty. */
export const SignaturePad = ({ onChange }) => {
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

/** Sends a photo to the workspace's files. Answers { imgId }, or { mess } to show. */
export const sendPhoto = async (photo, folder, collection, { company, server }) => {
    let blob = photo
    if (isHeic(photo)) {
        try {
            const { default: heic2any } = await import('heic2any')
            blob = await heic2any({ blob: photo, toType: 'image/jpeg', quality: 0.8 })
        } catch { return { mess: 'That photo could not be read. Take it again.' } }
    }
    const sent = await uploadFile(blob, `${company}/${folder}`, Date.now(), company, collection, server).catch(() => null)
    return sent?.imgId ? sent : { mess: sent?.mess || 'The photo could not be sent. Check the signal and press Save again. Nothing you typed is lost.' }
}
