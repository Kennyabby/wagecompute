import { drawFigures, drawHeading, fileName, numberPages, printable, tableLook } from '../../utils/pdfStyle'

// One person's attendance for a month on paper, in the same design as the
// payroll schedule (Payroll/payrollPdf.js). The libraries are large and load
// on the first print.

export const monthLabel = (month) => {
    const [year, number] = String(month || '').split('-').map(Number)
    return year && number ? new Date(Date.UTC(year, number - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : String(month || '')
}

const COLUMNS = [
    ['Date', (day) => day.date],
    ['Day', (day) => String(day.weekday || '').slice(0, 3)],
    ['First', (day) => day.firstText],
    ['Last', (day) => day.lastText],
    ['Offsite out', (day) => day.offsiteText],
    ['Hours', (day) => Number(day.hours || 0).toFixed(2)],
    ['Credit', (day) => Number(day.credit || 0).toFixed(2)],
    ['Notes', (day) => [
        day.singlePunch ? 'Single punch' : '',
        day.graceUsed ? 'Grace used' : '',
        day.belowHalfGrace ? 'Below-half grace' : '',
        day.late ? 'Late' : '',
        day.early ? 'Early' : '',
        day.offDay ? (day.worked ? 'Off day worked' : 'Off day') : '',
        day.holiday ? `Holiday: ${day.holiday}` : '',
        day.fixes?.length ? 'Fixed' : '',
    ].filter(Boolean).join(', ')],
    ['Penalties', (day) => (day.penalties || []).map((penalty) => penalty.name).join(', ')],
]

/** Resolves false when the address question was cancelled. */
export const saveLedgerPdf = async ({ ledger, company, logoUrl }) => {
    const { letterheadFor } = await import('../../utils/exportAddress')
    const address = [company?.address, company?.city, company?.state, company?.country].filter(Boolean).join(', ')
    const head = await letterheadFor({ name: company?.name || '', address, email: company?.emailid || '', phone: company?.phone || '' }, {}, 'Attendance ledger')
    if (!head) return false
    const [{ jsPDF }, { default: autoTable }, { loadPdfImage }] = await Promise.all([import('jspdf'), import('jspdf-autotable'), import('../../utils/pdfLogo')])
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
    const margin = 10
    const totals = ledger.totals || {}
    let y = drawHeading(doc, {
        company: { ...head, name: company?.name },
        logo: await loadPdfImage(logoUrl),
        margin,
        title: 'ATTENDANCE LEDGER',
        lines: [`${ledger.name} (${ledger.employeeId})`, monthLabel(ledger.month), totals.pending ? 'Waiting for approval' : 'Approved'],
    })
    y = drawFigures(doc, [
        ['Days on the clock', totals.days || 0],
        ['Full, 3/4 and half days', `${totals.fullDays || 0}, ${totals.threeQuarterDays || 0}, ${totals.halfDays || 0}`],
        ['Total credit', Number(totals.totalCredit || 0).toFixed(2)],
        ['Late and early days', `${totals.lateDays || 0} and ${totals.earlyDays || 0}`],
        ['Penalty amount (Naira)', Number(totals.penaltyAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })],
    ], y, { margin })
    autoTable(doc, {
        ...tableLook({ numeric: COLUMNS.map(([label]) => label === 'Hours' || label === 'Credit'), margin, fontSize: 7.5 }),
        head: [COLUMNS.map(([label]) => label)],
        body: ledger.days.map((day) => COLUMNS.map(([, read]) => printable(read(day)))),
        startY: y,
        columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
    })
    numberPages(doc, `${company?.name || ''}, attendance of ${ledger.name} for ${monthLabel(ledger.month)}`, { margin })
    doc.save(`${fileName(`Attendance ${ledger.name} ${ledger.month}`)}.pdf`)
    return true
}
