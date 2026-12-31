import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadPdfImage } from './pdfLogo'
import { letterheadFor } from './exportAddress'
import { drawFacts, drawHeading, drawSection, drawSignature, drawTotals, fileName, numberPages, penFor, printedOn, tableLook } from './pdfStyle'

/**
 * One paper in the shared design: a certificate, a waybill, a donor report.
 * facts: [label, value]. tables: { title, heads, rows, note, totals }, where a
 * head given as [words] is a column of figures and totals says how many of
 * the last rows are sums. sums: [label, value], the last one strongest.
 * Answers false when the person stopped at the question of which address.
 */
export const printPaper = (paper) => printPapers([paper], paper)

/** Several papers in one file, such as the report cards of a class. Each starts on a page of its own. */
export const printPapers = async (papers, { title, no = '', company, wide = false }) => {
    const head = await letterheadFor(company, {}, title)
    if (!head) return false
    const doc = new jsPDF({ orientation: wide ? 'landscape' : 'portrait' })
    const logo = await loadPdfImage(head.logoUrl)
    papers.forEach((paper, at) => { if (at) doc.addPage(); draw(doc, head, logo, paper) })
    numberPages(doc, [head.name, title, no].filter(Boolean).join(', '))
    doc.save(`${fileName(`${title} ${no}`)}.pdf`)
    return true
}

const draw = (doc, head, logo, { title, no = '', lines = [], facts = [], tables = [], sums = [], notes = [], signatures = [] }) => {
    const write = penFor(doc)
    const margin = 12
    const width = doc.internal.pageSize.getWidth()
    const height = doc.internal.pageSize.getHeight()
    let y = drawFacts(doc, facts, drawHeading(doc, { company: head, logo, title, lines: [no, ...lines, printedOn()] }))
    tables.forEach((t) => {
        if (t.title) y = drawSection(doc, t.title, y + 2)
        if (t.note) y += write(t.note, margin, y + 2, { size: 8.5, width: width - margin * 2, most: 6 }) * 4 + 1
        if (!t.rows.length) { y += write(t.nothing || 'Nothing recorded.', margin, y + 3, { size: 9 }) * 4 + 4; return }
        autoTable(doc, { startY: y + 1, head: [t.heads.map((h) => (Array.isArray(h) ? h[0] : h))], body: t.rows.map((r) => r.map((c) => String(c ?? ''))), ...tableLook({ numeric: t.heads.map(Array.isArray), totals: t.totals || 0, rows: t.rows.length }) })
        y = doc.lastAutoTable.finalY + 4
    })
    if (sums.length) y = drawTotals(doc, sums, y + 1)
    notes.filter(Boolean).forEach((words) => { if (y > height - 30) { doc.addPage(); y = 14 } y += write(words, margin, y + 3, { size: 9, width: width - margin * 2, most: 40 }) * 4.2 + 3 })
    if (signatures.length) {
        if (y > height - 45) { doc.addPage(); y = 14 }
        const each = (width - margin * 2 - 8 * (signatures.length - 1)) / signatures.length
        signatures.forEach((label, i) => drawSignature(doc, margin + i * (each + 8), y + 18, each, label))
    }
}
