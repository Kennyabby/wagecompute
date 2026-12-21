import { useEffect, useMemo, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { Button, Check, Dialog, Field, Notice } from '../Shared/ui/kit'
import { countOf, money } from './inventoryFields'
import { twoDp } from '../../Resources/twoDp'

// Label sizes in millimetres, as sold on sheets and thermal rolls.
const SIZES = {
    small: { label: 'Small, 38 x 25 mm', w: 38, h: 25, bar: 9, name: 2.6 },
    medium: { label: 'Medium, 50 x 30 mm', w: 50, h: 30, bar: 12, name: 3 },
    large: { label: 'Large, 70 x 40 mm', w: 70, h: 40, bar: 17, name: 3.6 },
}
const SHEETS = {
    sheet: 'A4 sheet, labels side by side',
    roll: 'Label printer, one label a page',
}

// A 13-digit barcode with a correct check digit is printed as EAN-13, the
// retail standard. Anything else goes out as Code 128, which takes any text.
const isEan13 = (text) => {
    if (!/^\d{13}$/.test(text)) return false
    const sum = text.slice(0, 12).split('').reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0)
    return (10 - (sum % 10)) % 10 === Number(text[12])
}

/** What a product's label carries, or '' when it has nothing to carry. */
export const codeOf = (product, source) => {
    const entered = String(product.barcode || '').trim()
    if (source === 'barcode') return entered
    if (source === 'barcodeOrId') return entered || String(product.i_d || '')
    return String(product.i_d || '')
}

const svgOf = (code, size) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    try {
        JsBarcode(svg, code, { format: isEan13(code) ? 'EAN13' : 'CODE128', displayValue: true, fontSize: 14, textMargin: 1, margin: 0, height: 60, width: 2, background: '#ffffff', lineColor: '#000000', font: 'monospace' })
    } catch (error) {
        return ''
    }
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('style', `width:100%;height:${size.bar}mm`)
    return svg.outerHTML
}

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const pageOf = ({ labels, size, sheet }) => `<!doctype html><html><head><meta charset="utf-8"><title>Barcode labels</title><style>
@page { size: ${sheet === 'roll' ? `${size.w}mm ${size.h}mm` : 'A4'}; margin: ${sheet === 'roll' ? '0' : '8mm'}; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
.sheet { display: flex; flex-wrap: wrap; gap: ${sheet === 'roll' ? '0' : '2mm'}; }
.label { width: ${size.w}mm; height: ${size.h}mm; padding: 1.5mm 2mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; overflow: hidden; break-inside: avoid; ${sheet === 'roll' ? 'break-after: page;' : 'border: 0.2mm dashed #bbb;'} }
.name { font-size: ${size.name}mm; font-weight: 700; line-height: 1.15; text-align: center; max-height: ${size.name * 2.4}mm; overflow: hidden; width: 100%; }
.foot { display: flex; justify-content: space-between; width: 100%; font-size: ${size.name * 0.8}mm; }
.price { font-weight: 700; }
</style></head><body><div class="sheet">${labels.map((l) => `<div class="label"><div class="name">${escape(l.name)}</div>${l.svg}${l.price || l.id ? `<div class="foot"><span>${escape(l.id)}</span><span class="price">${escape(l.price)}</span></div>` : ''}</div>`).join('')}</div></body></html>`

const Barcodes = ({ products, scope, onClose }) => {
    const [source, setSource] = useState('barcodeOrId')
    const [size, setSize] = useState('medium')
    const [sheet, setSheet] = useState('sheet')
    const [copies, setCopies] = useState('1')
    const [showPrice, setShowPrice] = useState(true)
    const [showId, setShowId] = useState(true)
    const [problem, setProblem] = useState('')
    const preview = useRef(null)
    const usable = useMemo(() => products.filter((p) => codeOf(p, source)), [products, source])
    const skipped = products.length - usable.length
    const n = Math.min(Math.max(Math.round(Number(copies) || 1), 1), 100)
    const first = usable[0]

    useEffect(() => {
        if (!preview.current || !first) return
        const code = codeOf(first, source)
        preview.current.innerHTML = svgOf(code, SIZES[size]) || ''
    }, [first, source, size])

    const print = () => {
        setProblem('')
        const chosen = SIZES[size]
        const labels = []
        const bad = []
        usable.forEach((p) => {
            const code = codeOf(p, source)
            const svg = svgOf(code, chosen)
            if (!svg) { bad.push(p.name); return }
            for (let i = 0; i < n; i += 1) labels.push({ name: p.name, svg, id: showId && code !== p.i_d ? p.i_d : '', price: showPrice && Number(p.salesPrice) > 0 ? money(p.salesPrice) : '' })
        })
        if (!labels.length) { setProblem('None of these products has anything to print.'); return }
        if (labels.length > 3000) { setProblem('That is over 3,000 labels. Print fewer products or copies at a time.'); return }
        const frame = document.createElement('iframe')
        frame.setAttribute('aria-hidden', 'true')
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
        document.body.appendChild(frame)
        const doc = frame.contentWindow.document
        doc.open()
        doc.write(pageOf({ labels, size: chosen, sheet }))
        doc.close()
        setTimeout(() => {
            frame.contentWindow.focus()
            frame.contentWindow.print()
            setTimeout(() => frame.remove(), 60000)
        }, 250)
        if (bad.length) setProblem(`${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''} could not be drawn and were left out.`)
    }

    return (
        <Dialog wide title={scope} onClose={onClose} onSubmit={print} footer={<><Button onClick={onClose}>Close</Button><Button variant='primary' type='submit' disabled={!usable.length}>Print {countOf(usable.length * n, 'label', 'labels')}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Check the labels'>{problem}</Notice></div> : null}
            <div className='inv-barcode'>
                <div className='inv-fields'>
                    <Field label='The barcode carries' hint={source === 'id' ? 'The product ID, such as PD00012. Scanning it at the till finds the product.' : source === 'barcode' ? 'The barcode typed on each product. Products without one are left out.' : 'The barcode typed on the product, or its ID where none is typed.'}>
                        <select value={source} onChange={(event) => setSource(event.target.value)}>
                            <option value='barcodeOrId'>Barcode field, or the product ID if empty</option>
                            <option value='barcode'>Barcode field only</option>
                            <option value='id'>Product ID</option>
                        </select>
                    </Field>
                    <Field label='Label size'><select value={size} onChange={(event) => setSize(event.target.value)}>{Object.entries(SIZES).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}</select></Field>
                    <Field label='Printing on'><select value={sheet} onChange={(event) => setSheet(event.target.value)}>{Object.entries(SHEETS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                    <Field label='Copies of each'><input type='number' min='1' max='100' value={twoDp(copies)} onChange={(event) => setCopies(event.target.value)} /></Field>
                </div>
                <div className='inv-checks'>
                    <Check label='Show the sales price' checked={showPrice} onChange={(event) => setShowPrice(event.target.checked)} />
                    <Check label='Show the product ID when the barcode is something else' checked={showId} onChange={(event) => setShowId(event.target.checked)} />
                </div>
                {first ? (
                    <div className='inv-label-preview' style={{ width: `${SIZES[size].w * 3.2}px`, minHeight: `${SIZES[size].h * 3.2}px` }}>
                        <strong>{first.name}</strong>
                        <div ref={preview} className='inv-label-bars' />
                        <div className='inv-label-foot'><span>{showId && codeOf(first, source) !== first.i_d ? first.i_d : ''}</span><span>{showPrice && Number(first.salesPrice) > 0 ? money(first.salesPrice) : ''}</span></div>
                    </div>
                ) : null}
                <p className='ux-note'>
                    {countOf(usable.length, 'product', 'products')} will print{n > 1 ? `, ${n} of each` : ''}.
                    {skipped ? ` ${countOf(skipped, 'product has', 'products have')} no barcode typed and ${skipped === 1 ? 'is' : 'are'} left out.` : ''}
                    {' '}13-digit barcodes print as EAN-13; everything else prints as Code 128.
                </p>
            </div>
        </Dialog>
    )
}

export default Barcodes
