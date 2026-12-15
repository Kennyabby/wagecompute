import { fitImageBox } from './pdfLogo'

// How every PDF the app makes looks: the company on the left and what the
// paper is on the right, figures in boxes, tables with a dark green heading,
// totals, signatures and page numbers. Each exporter brings its own contents
// and draws them with these, so the papers of all modules match. Documents
// are A4 in millimetres.
//
// The colours are the ones in styles/tokens.css. A PDF cannot read CSS
// variables, so a change there has to be made here too.
export const GREEN = [43, 106, 75] // --brand-secondary
export const DEEP = [23, 56, 41] // --brand-primary
export const INK = [33, 43, 36] // --gray-800
export const SOFT = [93, 108, 99] // --ux-muted
export const LINE = [226, 232, 228] // --gray-200
export const TINT = [240, 246, 242]
export const PALE = [214, 233, 222] // small text on green
export const WHITE = [255, 255, 255]
const BAD = [163, 58, 42]

// The PDF's own font has Latin letters only. A letter such as a dotted o
// loses its mark instead of printing as rubbish.
const SWAPS = { '\u20a6': 'N', '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2022': '-', '\u2026': '...', '\u2212': '-', '\u202f': ' ', '\u2009': ' ' }
export const printable = (value) => Array.from(String(value ?? '').normalize('NFC')).map((letter) => {
    if (letter.codePointAt(0) < 256) return letter
    if (SWAPS[letter] !== undefined) return SWAPS[letter]
    const bare = letter.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return bare && bare.codePointAt(0) < 256 ? bare : '?'
}).join('')

export const fileName = (text) => printable(text).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Report'
export const exact = (value) => Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = (date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const printedOn = () => `Printed ${day(new Date())}, ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`

/** Text in one call: style, size, colour, then where. Answers the lines used. */
export const penFor = (doc) => (text, x, y, { size = 9, bold = false, color = INK, align = 'left', width, most = 3 } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
    const lines = width ? doc.splitTextToSize(printable(text), width).slice(0, most) : [printable(text)]
    doc.text(lines, x, y, { align })
    return lines.length
}

/**
 * The top of the first page. company: { name, address, email, phone }.
 * lines: what stands under the title, such as the period; the first one is
 * the strongest. filters: what the report was narrowed to, as [name, value].
 * Answers where the rest can start.
 */
export const drawHeading = (doc, { company = {}, logo, title, lines = [], filters = [], margin = 12 }) => {
    const write = penFor(doc)
    const width = doc.internal.pageSize.getWidth()
    doc.setFillColor(...GREEN)
    doc.rect(0, 0, width, 3, 'F')
    let x = margin
    if (logo) {
        const { w, h } = fitImageBox(logo, 24, 20)
        try { doc.addImage(logo.dataUrl, logo.format, margin, 10, w, h); x += w + 5 } catch (error) { /* A logo the PDF cannot hold is left out. */ }
    }
    // The two sides never meet, however long the names on them are.
    const side = width > 250 ? 112 : 74
    const room = width - margin - side - 6 - x
    let y = 15
    if (company.name) y += write(company.name, x, y, { size: 14, bold: true, color: DEEP, width: room, most: 3 }) * 5.6
    if (company.address) y += write(company.address, x, y, { size: 8.5, color: SOFT, width: room, most: 8 }) * 3.9
    const reach = [company.email, company.phone].filter(Boolean).join('   ')
    if (reach) y += write(reach, x, y, { size: 8.5, color: SOFT, width: room }) * 3.9
    doc.setFont('helvetica', 'bold').setFontSize(15)
    const size = doc.splitTextToSize(printable(title), side).length > 1 ? 12 : 15
    let right = 15.5
    right += write(title, width - margin, right, { size, bold: true, color: GREEN, align: 'right', width: side, most: 4 }) * (size * 0.4)
    lines.filter(Boolean).forEach((text, index) => {
        right += write(text, width - margin, right, { size: index ? 8.5 : 10, bold: !index, color: index ? SOFT : INK, align: 'right', width: side, most: 4 }) * (index ? 4.1 : 4.6)
    })
    let foot = Math.max(y, right, 30) + 1
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.3)
    doc.line(margin, foot, width - margin, foot)
    const kept = filters.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    if (kept.length) foot += 4.6 + (write(`Only: ${kept.map(([name, value]) => `${name}: ${value}`).join('   |   ')}`, margin, foot + 4.8, { size: 8, color: SOFT, width: width - margin * 2, most: 30 }) - 1) * 3.4
    return foot + 5
}

/** Figures side by side, the last one the strongest. Answers where the rest can start. */
export const drawFigures = (doc, figures, y, { margin = 12, across = 5, strong = true } = {}) => {
    const write = penFor(doc)
    const wide = doc.internal.pageSize.getWidth() - margin * 2
    const row = Math.min(across, figures.length)
    const box = (wide - 4 * (row - 1)) / row
    figures.forEach(([label, value], index) => {
        const x = margin + (index % row) * (box + 4)
        const top = y + Math.floor(index / row) * 18
        const last = strong && index === figures.length - 1
        doc.setFillColor(...(last ? GREEN : TINT))
        doc.roundedRect(x, top, box, 14, 1.5, 1.5, 'F')
        write(label, x + 4, top + 5, { size: 7.5, color: last ? PALE : SOFT, width: box - 6, most: 1 })
        const text = printable(value)
        doc.setFont('helvetica', 'bold').setFontSize(11.5)
        write(text, x + 4, top + 10.8, { size: doc.getTextWidth(text) > box - 7 ? 8.5 : 11.5, bold: true, color: last ? WHITE : INK, width: box - 6, most: 1 })
    })
    return y + Math.ceil(figures.length / row) * 18 + 2
}

/** Who and what a document is about, in a tinted card of two columns.
 *  facts: [label, value]. Empty ones are left out. */
export const drawFacts = (doc, facts, y, { margin = 12 } = {}) => {
    const write = penFor(doc)
    const kept = facts.filter(([, value]) => String(value ?? '').trim())
    if (!kept.length) return y
    const wide = doc.internal.pageSize.getWidth() - margin * 2
    const half = (wide - 10) / 2
    doc.setFont('helvetica', 'normal').setFontSize(9)
    const heights = []
    kept.forEach(([, value], index) => { const lines = Math.min(doc.splitTextToSize(printable(value), half - 32).length, 3); const row = Math.floor(index / 2); heights[row] = Math.max(heights[row] || 0, 1.4 + lines * 4) })
    doc.setFillColor(...TINT)
    doc.roundedRect(margin, y, wide, heights.reduce((sum, height) => sum + height, 0) + 6, 2, 2, 'F')
    let top = y + 7
    heights.forEach((height, row) => {
        kept.slice(row * 2, row * 2 + 2).forEach(([label, value], side) => {
            const x = margin + 5 + side * half
            write(label, x, top, { size: 8, color: SOFT })
            write(value, x + 30, top, { size: 9, width: half - 32 })
        })
        top += height
    })
    return top + 3.5
}

/** A heading inside a paper. Moves to a new page when too little is left. */
export const drawSection = (doc, text, y, { margin = 12 } = {}) => {
    let top = y
    if (top > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); top = 14 }
    penFor(doc)(text, margin, top + 3, { size: 11, bold: true, color: GREEN })
    return top + 6
}

/**
 * The look of a table, to spread into autoTable's options. numeric: for each
 * column, whether it holds figures. totals: how many of the last body rows
 * are totals. strong: (row) => whether a body row stands out, given its index.
 */
export const tableLook = ({ numeric = [], totals = 0, rows = 0, strong = () => false, margin = 12, fontSize = 8.5 } = {}) => ({
    theme: 'plain',
    margin: { left: margin, right: margin, top: 14, bottom: 16 },
    rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize, cellPadding: { top: 1.8, bottom: 1.8, left: 1.8, right: 1.8 }, overflow: 'linebreak', textColor: INK, valign: 'middle', lineColor: LINE, lineWidth: { bottom: 0.15 } },
    headStyles: { fillColor: DEEP, textColor: 255, fontStyle: 'bold', valign: 'middle', lineWidth: 0 },
    footStyles: { fillColor: TINT, textColor: INK, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 252, 251] },
    didParseCell: ({ cell, column, row, section }) => {
        cell.text = cell.text.map(printable)
        if (numeric[column.index]) cell.styles.halign = 'right'
        if (section !== 'body') return
        if ((totals && row.index >= rows - totals) || strong(row.index)) { cell.styles.fontStyle = 'bold'; cell.styles.fillColor = TINT }
        if (numeric[column.index] && /^-\s?[A-Z]*\s?\d/.test(cell.text.join(''))) cell.styles.textColor = BAD
    },
})

/** Sums at the right hand side, the last one on green. rows: [label, value]. */
export const drawTotals = (doc, rows, y, { margin = 12, width: wide = 84 } = {}) => {
    const write = penFor(doc)
    let top = y
    if (top + rows.length * 6 + 12 > doc.internal.pageSize.getHeight() - 16) { doc.addPage(); top = 14 }
    const right = doc.internal.pageSize.getWidth() - margin
    rows.slice(0, -1).forEach(([label, value]) => {
        write(label, right - wide + 4, top + 4, { size: 9, color: SOFT })
        write(value, right - 4, top + 4, { size: 9, align: 'right' })
        top += 6
    })
    const [label, value] = rows[rows.length - 1]
    doc.setFillColor(...GREEN)
    doc.roundedRect(right - wide, top + 1, wide, 11, 1.5, 1.5, 'F')
    write(label, right - wide + 4, top + 8, { size: 9, bold: true, color: WHITE })
    write(value, right - 4, top + 8.2, { size: 12, bold: true, color: WHITE, align: 'right' })
    return top + 17
}

export const drawSignature = (doc, x, y, width, label) => {
    const write = penFor(doc)
    doc.setDrawColor(...INK)
    doc.setLineWidth(0.25)
    doc.line(x, y, x + width, y)
    write(label, x, y + 4.5, { size: 8, bold: true })
    write('Name, signature and date', x, y + 8.3, { size: 7.5, color: SOFT })
}

/** At the foot of every page: what the paper is and which page of it. Last. */
export const numberPages = (doc, text, { margin = 12 } = {}) => {
    const write = penFor(doc)
    const pages = doc.getNumberOfPages()
    const width = doc.internal.pageSize.getWidth()
    const height = doc.internal.pageSize.getHeight()
    for (let page = 1; page <= pages; page += 1) {
        doc.setPage(page)
        write(text, margin, height - 7, { size: 7.5, color: SOFT, width: width - margin * 2 - 30, most: 1 })
        write(`Page ${page} of ${pages}`, width - margin, height - 7, { size: 7.5, color: SOFT, align: 'right' })
    }
}
