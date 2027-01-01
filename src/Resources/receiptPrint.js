import { escapeHtml } from '../utils/escapeHtml'

// Printed slips for thermal receipt printers. Each kind has its own design,
// set in Settings, Receipts and stored as Settings { name: 'receiptDesigns' }
// (saved through /settings/saveReceiptDesigns). A design only switches parts
// on and off and sets texts; the layout is the same for every kind, so a
// change here reaches all of them.

export const RECEIPT_TYPES = [
    { key: 'payment', label: 'Payment receipt', about: 'Printed after an order is paid. Lists what was bought and how it was paid.' },
    { key: 'bill', label: 'Customer bill', about: 'Printed before payment, for the customer to check and pay.' },
    { key: 'kitchen', label: 'Kitchen slip', about: 'Sent to the kitchen with the items it prepares.' },
    { key: 'bar', label: 'Bar slip', about: 'Sent to the bar or sales point with the items it serves.' },
]

const BASE = {
    logo: 'company', logoFile: '', logoSize: 'medium',
    showName: true, showAddress: true, showPhone: true, showEmail: false,
    showOrderNumber: true, showTable: true, showHandler: true, showDate: true,
    showPrices: true, showTax: false, taxLabel: 'VAT', taxRate: 7.5, showPayments: false,
    header: '', footer: '', textSize: 'normal', paper: '80mm', copies: 1,
}

// What each kind prints when nothing has been saved. These match what the
// till printed before designs could be set, apart from the tax line, which
// is now worked out from the rate instead of a fixed split.
export const RECEIPT_DEFAULTS = {
    payment: { ...BASE, title: 'Payment Receipt', showTax: true, showPayments: true, footer: 'Thank you for your business!' },
    bill: { ...BASE, title: 'Customer Bill', showTax: true, footer: 'Kindly pay only to the company account. Thank you!' },
    kitchen: { ...BASE, title: 'Kitchen Order Slip', logo: 'none', showAddress: false, showPhone: false, textSize: 'large', footer: 'For kitchen use only.' },
    bar: { ...BASE, title: 'Order Slip', logo: 'none', showAddress: false, showPhone: false, textSize: 'large', footer: 'For bar use only.' },
}

export const driveImage = (fileId) => (fileId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w600` : '')

// A logo uploaded for one slip is served by the API's logo proxy, which
// reads it from Drive itself. A Drive link printed blank on a till not
// signed in to the Google account holding the file. company.fileBase is the
// API address; without it (older callers) the Drive link is used.
const customLogo = (fileId, base) => {
    if (!fileId) return ''
    if (!base || !/^[A-Za-z0-9_-]{10,200}$/.test(fileId)) return driveImage(fileId)
    return `${String(base).replace(/\/+$/, '')}/public/logo-proxy/${fileId}`
}

/** The address of the logo a design prints, before any copy kept in memory. */
export const logoAddress = (design, company = {}) => {
    const d = { ...BASE, ...design }
    return d.logo === 'custom' ? customLogo(d.logoFile, company.fileBase) : d.logo === 'company' ? safeSrc(company.logoUrl) : ''
}

// Logos fetched once and kept as data addresses. The print frame waits only
// 2.5 seconds for pictures, and the proxy takes about two seconds to read a
// logo from Drive the first time, so a slip printed early came out without
// it. Kept in memory, the logo is on the page before printing starts, also
// when the till has lost its connection.
const KEPT = new Map()
const KEPT_TYPES = /^image\/(png|jpeg|gif|webp)$/i
const KEPT_MOST_BYTES = 1.5 * 1024 * 1024
export const keepLogo = async (src) => {
    if (!src || KEPT.has(src) || typeof fetch !== 'function' || typeof FileReader === 'undefined') return
    try {
        const resp = await fetch(src, { credentials: 'omit' })
        if (!resp.ok) return
        const blob = await resp.blob()
        if (!KEPT_TYPES.test(blob.type) || blob.size > KEPT_MOST_BYTES) return
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = reject
            reader.readAsDataURL(blob)
        })
        if (typeof data === 'string' && data.startsWith('data:image/')) KEPT.set(src, data)
    } catch (e) {
        // Not kept: the slip falls back to the address and the print wait.
    }
}

/** Fetches every logo the saved designs print, ahead of the first slip. */
export const keepReceiptLogos = (settings, company) => Promise.all(
    RECEIPT_TYPES.map(({ key }) => keepLogo(logoAddress(designFor(settings, key), company))),
)

export const designsFrom = (settings) => (settings || []).find((entry) => entry?.name === 'receiptDesigns')?.designs || {}

export const designFor = (settings, type) => ({ ...(RECEIPT_DEFAULTS[type] || BASE), ...(designsFrom(settings)[type] || {}) })

const amount = (value) => `₦${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const lines = (text) => escapeHtml(String(text || '')).split('\n').map((line) => line.trim()).filter(Boolean).join('<br/>')
const LOGO_PX = { small: 90, medium: 140, large: 200 }

// Only web picture addresses reach the page: never javascript:, data: or
// anything with quotes or spaces. http is allowed because the company logo
// comes through this server's own /public/logo-proxy, which is http on a
// local server and in the desktop app; https only dropped the logo there.
const safeSrc = (src) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(src || '')) ? String(src) : '')
// A data address reaches the page only from keepLogo, which fetched it
// itself and checked it is one of the four web picture types (no SVG). One
// sent in as a logo address is still refused by safeSrc.
const keptSrc = (data) => (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(String(data || '')) ? data : '')

/**
 * The whole page for one slip.
 * company: { name, address, phone, email, logoUrl, fileBase }
 * slip: { title?, orderNumber, table, place, handler, date, items: [{ name, quantity, total }],
 *         total, payments: [{ label, amount, receipt }], change, paid, notes, edited,
 *         vat: { net, lines: [{ type, rate, net, tax }], taxId, registrationNo } }
 */
export const receiptHtml = (design, company = {}, slip = {}) => {
    const d = { ...BASE, ...design }
    const address = logoAddress(d, company)
    const logoSrc = keptSrc(KEPT.get(address)) || safeSrc(address)
    const width = d.paper === '58mm' ? 58 : 80
    const font = d.textSize === 'large' ? 13 : 11.5
    const reach = [d.showAddress ? company.address : '', d.showPhone ? company.phone : '', d.showEmail ? company.email : ''].filter(Boolean)
    const facts = [
        d.showOrderNumber && slip.orderNumber ? ['Order', `#${slip.orderNumber}`] : null,
        d.showTable && (slip.table || slip.place) ? ['Table', [slip.table, slip.place ? `(${slip.place})` : ''].filter(Boolean).join(' ')] : null,
        d.showHandler && slip.handler ? ['Served by', slip.handler] : null,
        d.showDate ? ['Date', slip.date || new Date().toLocaleString()] : null,
    ].filter(Boolean)
    const total = Number(slip.total || 0)
    const rate = Number(d.taxRate || 0)
    // Prices already include the tax, so the tax is the part of the total
    // above the net: total x rate / (100 + rate).
    // With VAT set up, what the order really carries prints instead of the rate
    // typed here, and it prints whatever the design says, as the law asks.
    const vat = slip.vat || null
    const tax = !vat && d.showTax && rate > 0 ? Math.round(total * rate / (100 + rate) * 100) / 100 : 0
    const payments = d.showPayments ? (slip.payments || []).filter((pay) => Number(pay.amount) > 0) : []
    const title = [slip.title || d.title, slip.edited ? '(Edited)' : ''].filter(Boolean).join(' ')

    return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>
        @page { size: ${width}mm auto; margin: 0; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; background: #fff; color: #000; }
        .r { width: ${width}mm; padding: 3mm ${width === 58 ? 2 : 4}mm 6mm; font: ${font}px/1.35 "Courier New", Courier, monospace; }
        .c { text-align: center; }
        .logo { display: block; margin: 0 auto 2mm; max-width: ${LOGO_PX[d.logoSize] || 140}px; max-height: ${Math.round((LOGO_PX[d.logoSize] || 140) * 0.6)}px; object-fit: contain; filter: grayscale(1); }
        .name { font-size: 1.25em; font-weight: 700; margin: 0 0 1mm; }
        .reach { margin: 0 0 1mm; }
        .title { font-weight: 700; font-size: 1.1em; margin: 2mm 0 1mm; letter-spacing: .04em; text-transform: uppercase; }
        .note { margin: 1mm 0; }
        .rule { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
        .row { display: flex; justify-content: space-between; gap: 2mm; }
        .row span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .row span:last-child { white-space: nowrap; text-align: right; }
        .qty { white-space: nowrap; }
        .big { font-weight: 700; font-size: 1.2em; }
        .muted { font-size: .92em; }
    </style></head><body><div class="r">
        ${logoSrc ? `<img class="logo" src="${escapeHtml(logoSrc)}" alt=""/>` : ''}
        ${d.showName && company.name ? `<p class="c name">${escapeHtml(company.name)}</p>` : ''}
        ${reach.length ? `<p class="c reach muted">${reach.map((part) => escapeHtml(part)).join('<br/>')}</p>` : ''}
        ${vat?.taxId ? `<p class="c reach muted">Tax ID ${escapeHtml(vat.taxId)}${vat.registrationNo ? `<br/>Reg. no. ${escapeHtml(vat.registrationNo)}` : ''}</p>` : ''}
        ${d.header ? `<p class="c note">${lines(d.header)}</p>` : ''}
        <p class="c title">${escapeHtml(title)}</p>
        ${facts.map(([label, value]) => `<div class="row muted"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`).join('')}
        <hr class="rule"/>
        ${(slip.items || []).map((item) => `<div class="row"><span>${escapeHtml(item.name)} <span class="qty">x ${escapeHtml(item.quantity)}</span></span>${d.showPrices ? `<span>${amount(item.total)}</span>` : '<span></span>'}</div>`).join('')}
        <hr class="rule"/>
        ${d.showPrices ? `
            ${tax ? `<div class="row"><span>Net</span><span>${amount(total - tax)}</span></div><div class="row"><span>${escapeHtml(d.taxLabel || 'Tax')} ${escapeHtml(rate)}% (included)</span><span>${amount(tax)}</span></div>` : ''}
            ${vat ? `<div class="row"><span>Before VAT</span><span>${amount(vat.net)}</span></div>${(vat.lines || []).filter((line) => line.net || line.tax).map((line) => (line.type === 'standard'
                ? `<div class="row"><span>VAT ${escapeHtml(line.rate)}%</span><span>${amount(line.tax)}</span></div>`
                : `<div class="row"><span>${line.type === 'zero' ? 'Zero rated' : 'VAT exempt'}</span><span>${amount(line.net)}</span></div>`)).join('')}` : ''}
            <div class="row big"><span>Total</span><span>${amount(total)}</span></div>
        ` : ''}
        ${payments.length ? `<hr class="rule"/>${payments.map((pay) => `<div class="row"><span>${escapeHtml(pay.label)}${pay.receipt ? ` (${escapeHtml(pay.receipt)})` : ''}</span><span>${amount(pay.amount)}</span></div>`).join('')}
            ${Number(slip.change) ? `<div class="row"><span>Change</span><span>${amount(slip.change)}</span></div>` : ''}
            ${slip.paid !== undefined ? `<div class="row big"><span>Paid</span><span>${amount(slip.paid)}</span></div>` : ''}` : ''}
        ${slip.notes ? `<p class="note">${lines(slip.notes)}</p>` : ''}
        ${d.footer ? `<hr class="rule"/><p class="c note">${lines(d.footer)}</p>` : ''}
    </div></body></html>`
}

// Prints through a hidden frame, once per copy, after the logo has loaded
// (a slip printed before its picture arrives comes out without it).
export const printReceipt = (html, copies = 1) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(frame)
    const doc = frame.contentDocument
    const count = Math.min(3, Math.max(1, Number(copies) || 1))
    doc.open()
    // Each copy is the same slip on its own page.
    const open = html.indexOf('<body>') + 6
    const close = html.lastIndexOf('</body>')
    const inner = html.slice(open, close)
    doc.write(count > 1
        ? html.slice(0, open) + Array.from({ length: count }, (_, n) => `<div${n < count - 1 ? ' style="page-break-after:always"' : ''}>${inner}</div>`).join('') + html.slice(close)
        : html)
    doc.close()
    let printed = false
    const go = () => {
        if (printed) return
        printed = true
        frame.contentWindow.focus()
        frame.contentWindow.print()
        setTimeout(() => frame.remove(), 1500)
    }
    const pictures = Array.from(doc.images || [])
    const waiting = pictures.filter((img) => !img.complete)
    if (!waiting.length) return go()
    let left = waiting.length
    waiting.forEach((img) => { const done = () => { left -= 1; if (!left) go() }; img.onload = done; img.onerror = done })
    // A picture that never answers does not hold the slip back.
    setTimeout(go, 2500)
    return undefined
}
