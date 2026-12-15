import { drawFigures, drawHeading, drawSignature, DEEP, fileName, GREEN, INK, LINE, numberPages, PALE, penFor, printable, SOFT, tableLook, TINT, WHITE } from '../../utils/pdfStyle'
import { exact, inWords, monthText, slipNumber, sumOf } from './payrollFields'
import { showDate } from '../Employees/employeeFields'

// The payroll on paper: the schedule the managing director signs, and pay
// slips, one to a page. PaySlip.js shows the same slip on screen, so a change
// to one belongs in both. The libraries are large and load on the first print.

const letterhead = async (company, title) => {
    const { letterheadFor } = await import('../../utils/exportAddress')
    const address = [company?.address, company?.city, company?.state, company?.country].filter(Boolean).join(', ')
    return letterheadFor({ name: company?.name || '', address, email: company?.emailid || '', phone: company?.phone || '' }, {}, title)
}
const tools = () => Promise.all([import('jspdf'), import('jspdf-autotable'), import('../../utils/pdfLogo')])

/** Resolves false when the address question was cancelled. */
export const savePayrollSchedule = async ({ rows, period, company, logoUrl }) => {
    const head = await letterhead(company, 'Staff Payroll')
    if (!head) return false
    const [{ jsPDF }, { default: autoTable }, { loadPdfImage }] = await tools()
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
    const write = penFor(doc)
    const width = doc.internal.pageSize.getWidth()
    const height = doc.internal.pageSize.getHeight()
    const margin = 10
    const unsaved = rows.filter((row) => !row.saved).length
    let y = drawHeading(doc, { company: { ...head, name: company?.name }, logo: await loadPdfImage(logoUrl), margin, title: 'STAFF PAYROLL', lines: [monthText(period), `Prepared ${showDate(new Date())}`, unsaved ? `${unsaved} not saved yet` : 'All pay slips saved'] })

    // The month in five figures, above the list they come from.
    const figures = [['People', new Set(rows.map((row) => row.id)).size], ['Salaries for the month (Naira)', exact(sumOf(rows, 'salary'))], ['Actual gross (Naira)', exact(sumOf(rows, 'gross'))], ['Deductions (Naira)', exact(sumOf(rows, 'deductions'))], ['Net pay (Naira)', exact(sumOf(rows, 'net'))]]
    y = drawFigures(doc, figures, y, { margin })

    const columns = [
        ['S/N', (row, index) => index + 1, 8], ['ID', (row) => row.id, 11], ['Name', (row) => row.name, 33], ['Sex', (row) => String(row.gender || '').charAt(0).toUpperCase(), 8],
        ['Unit and position', (row) => [row.department, row.position].filter(Boolean).join(', '), 29], ['Employed', (row) => showDate(row.hiredDate), 18], ['Bank', (row) => row.bankName, 22], ['Account number', (row) => row.accountNo, 21],
        ['Days', (row) => `${row.days} of ${row.expected}`, 14],
        ['Basic rate', 'basicRate'], ['Gross per annum', 'annual'], ['Gross per month', 'salary'], ['Actual gross', 'gross'], ['Deductions', 'deductions'], ['Net pay', 'net'],
    ]
    const money = (key) => typeof key === 'string'
    const summed = ['annual', 'salary', 'gross', 'deductions', 'net']
    autoTable(doc, {
        ...tableLook({ numeric: columns.map(([, key]) => money(key)), margin, fontSize: 7 }),
        head: [columns.map(([label]) => label)],
        body: rows.map((row, index) => columns.map(([, key]) => (money(key) ? exact(row[key]) : printable(key(row, index))))),
        foot: [columns.map(([, key], index) => (index === 2 ? 'Total' : summed.includes(key) ? exact(sumOf(rows, key)) : ''))],
        showFoot: 'lastPage',
        startY: y,
        columnStyles: Object.fromEntries(columns.map(([, key, size], index) => [index, { halign: money(key) ? 'right' : 'left', ...(size ? { cellWidth: size } : {}), ...(key === 'net' ? { fontStyle: 'bold' } : {}) }])),
    })
    y = doc.lastAutoTable.finalY
    if (y > height - 48) { doc.addPage(); y = 12 }
    write(`All amounts are in naira. Net pay: ${inWords(sumOf(rows, 'net'))}.`, margin, y + 6, { size: 8, color: SOFT, width: width - margin * 2 })
    const sign = (width - margin * 2 - 24) / 3
    ;['PREPARED BY', 'CHECKED BY', 'SIGNED BY (MANAGING DIRECTOR)'].forEach((label, index) => drawSignature(doc, margin + index * (sign + 12), y + 26, sign, label))
    numberPages(doc, `${company?.name || ''}, payroll for ${monthText(period)}`, { margin })
    doc.save(`${fileName(`Payroll ${monthText(period)}`)}.pdf`)
    return true
}

const barcode = async (text) => {
    const { default: JsBarcode } = await import('jsbarcode')
    const canvas = document.createElement('canvas')
    JsBarcode(canvas, text, { format: 'CODE128', width: 2, height: 60, displayValue: false, margin: 0 })
    return canvas.toDataURL('image/png')
}

const slipPage = (doc, autoTable, write, { line, head, company, logo, photo, code, notes, fit }) => {
    const margin = 14
    const width = doc.internal.pageSize.getWidth()
    const wide = width - margin * 2
    let y = drawHeading(doc, { company: { ...head, name: company?.name }, logo, margin, title: 'PAY SLIP', lines: [monthText(line), `No. ${slipNumber(line)}`, `Issued ${showDate(new Date())}`] })

    // Who it is for, with the photo when there is one.
    const top = y
    doc.setFillColor(...TINT)
    const card = 45
    doc.roundedRect(margin, top, wide, card, 2, 2, 'F')
    let x = margin + 5
    if (photo) {
        const { w, h } = fit(photo, 27, 35)
        try { doc.addImage(photo.dataUrl, photo.format, x, top + 5, w, h); x += 32 } catch (error) { /* A picture the PDF cannot hold is left out. */ }
    }
    write(line.name || line.id, x, top + 9, { size: 13, bold: true, width: width - margin - 5 - x, most: 1 })
    write([line.position, line.department].filter(Boolean).join(', '), x, top + 14, { size: 9, color: SOFT, width: width - margin - 5 - x, most: 1 })
    const sides = [
        [['Employee ID', line.id], ['Engaged', showDate(line.hiredDate)], ['Date of birth', showDate(line.dateOfBirth)], ['Sex', line.gender], ['Phone', line.phoneNo]],
        [['Payment date', `${line.monthDays} ${monthText(line)}`], ['Bank', line.bankName], ['Branch', line.bankBranch], ['Account', line.accountNo], ['Address', line.address]],
    ]
    const half = (width - margin - 5 - x) / 2
    sides.forEach((side, at) => side.forEach(([label, value], index) => {
        const left = x + at * half
        write(label, left, top + 21.5 + index * 4.5, { size: 8, color: SOFT })
        write(value || '-', left + 22, top + 21.5 + index * 4.5, { size: 8.5, width: half - 24, most: index === 4 && at ? 2 : 1 })
    }))
    y = top + card + 5

    // Days
    const days = [['Expected days', line.expected], ['Days worked', line.days], ['Absent days', line.absent], ['Monthly salary (Naira)', exact(line.salary)]]
    const box = (wide - 12) / 4
    days.forEach(([label, value], index) => {
        const left = margin + index * (box + 4)
        doc.setDrawColor(...LINE)
        doc.setLineWidth(0.3)
        doc.roundedRect(left, y, box, 14, 1.5, 1.5, 'S')
        write(label, left + 4, y + 5, { size: 7.5, color: SOFT })
        write(value, left + 4, y + 11, { size: 11.5, bold: true })
    })
    y += 20

    // What is earned and what is taken, side by side.
    const column = (wide - 6) / 2
    const table = (left, title, rows, total, sum) => {
        autoTable(doc, {
            theme: 'plain',
            startY: y,
            tableWidth: column,
            margin: { left, right: width - left - column },
            head: [[title, 'Naira']],
            body: rows.map(([label, value]) => [label, exact(value)]),
            foot: [[total, exact(sum)]],
            styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 2.3, bottom: 2.3, left: 3, right: 3 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 } },
            headStyles: { fillColor: DEEP, textColor: 255, fontSize: 8.5, lineWidth: 0 },
            footStyles: { fillColor: TINT, fontStyle: 'bold' },
            didParseCell: ({ cell, column: at }) => { if (at.index) cell.styles.halign = 'right' },
        })
        return doc.lastAutoTable.finalY
    }
    const earned = table(margin, 'Earnings', [['Pay for the days worked', line.pay], ['Salary adjustment', line.adjustment], ['Bonus', line.bonus]], 'Gross pay', line.gross)
    const taken = table(margin + column + 6, 'Deductions', [['Previous debt', line.prevDebt], ['Debt due', line.debtDue], ['Shortages', line.shortages], ['Penalties', line.penalties]], 'Total deductions', line.deductions)
    y = Math.max(earned, taken) + 5

    doc.setFillColor(...GREEN)
    doc.roundedRect(margin, y, wide, 19, 2, 2, 'F')
    write('NET PAY', margin + 6, y + 7.5, { size: 9.5, bold: true, color: WHITE })
    write(inWords(line.net), margin + 6, y + 12.5, { size: 8, color: PALE, width: wide - 74, most: 2 })
    write(`NGN ${exact(line.net)}`, width - margin - 6, y + 12, { size: 16, bold: true, color: WHITE, align: 'right' })
    y += 24
    if (line.net < 0) { write('More is owed than was earned. The balance goes to next month as previous debt.', margin, y, { size: 8, color: SOFT }); y += 5 }

    y += 18
    const sign = (wide - 30) / 2
    drawSignature(doc, margin, y, sign, 'ACCOUNT OFFICER / CASHIER')
    drawSignature(doc, margin + sign + 30, y, sign, 'MANAGING DIRECTOR')
    y += 17
    const said = notes.flatMap((note) => { doc.setFont('helvetica', 'normal').setFontSize(7.8); return doc.splitTextToSize(printable(note), wide - 8) }).slice(0, 12)
    if (said.length) {
        doc.setFillColor(...TINT)
        doc.roundedRect(margin, y, wide, said.length * 3.8 + 9, 2, 2, 'F')
        write('Please note', margin + 4, y + 5.2, { size: 8, bold: true })
        write(said[0], margin + 4, y + 9.4, { size: 7.8, color: SOFT })
        if (said.length > 1) doc.text(said.slice(1), margin + 4, y + 13.1, { lineHeightFactor: 1.38 })
    }
    const foot = doc.internal.pageSize.getHeight()
    if (code) doc.addImage(code, 'PNG', width / 2 - 28, foot - 18, 56, 8)
    write(slipNumber(line), width / 2, foot - 6.5, { size: 7.5, color: SOFT, align: 'center' })
}

/**
 * Pay slips, one to a page. lines as the server sends them; photoOf(line) is
 * the address of a person's picture, and onProgress(n) says how far it is.
 * Resolves false when the address question was cancelled.
 */
export const savePaySlips = async ({ lines, company, logoUrl, notes = [], photoOf, onProgress = () => {} }) => {
    const head = await letterhead(company, lines.length === 1 ? 'Pay Slip' : 'Pay Slips')
    if (!head) return false
    const [{ jsPDF }, { default: autoTable }, { loadPdfImage, fitImageBox }] = await tools()
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
    const write = penFor(doc)
    const logo = await loadPdfImage(logoUrl)
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]
        onProgress(index + 1)
        if (index) doc.addPage()
        // One at a time, so a long run does not ask for every photo at once.
        // eslint-disable-next-line no-await-in-loop
        const [photo, code] = await Promise.all([loadPdfImage(photoOf(line)), barcode(slipNumber(line)).catch(() => null)])
        slipPage(doc, autoTable, write, { line, head, company, logo, photo, code, notes, fit: fitImageBox })
    }
    doc.save(`${fileName(lines.length === 1 ? `Pay slip ${lines[0].name || lines[0].id} ${monthText(lines[0])}` : `Pay slips ${monthText(lines[0])}`)}.pdf`)
    return true
}
