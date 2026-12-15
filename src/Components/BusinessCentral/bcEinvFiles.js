import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { readAmount, readDate } from './bcStatement'
import { formatValue } from './bcFormat'
import { drawFacts, drawHeading, drawTotals, fileName, LINE, numberPages, penFor, SOFT, tableLook } from '../../utils/pdfStyle'

// ---------------------------------------------------- Spreadsheet import ----

// One row per invoice line. Rows that share a document number make up one
// invoice, and the invoice's own details are taken from its first row.
export const IMPORT_COLUMNS = [
    ['documentNo', 'Document No'],
    ['docType', 'Type'],
    ['issueDate', 'Date'],
    ['dueDate', 'Due Date'],
    ['buyerRef', 'Customer No'],
    ['buyerName', 'Customer Name'],
    ['buyerTin', 'Customer TIN'],
    ['buyerEmail', 'Customer Email'],
    ['street', 'Street'],
    ['city', 'City'],
    ['postalZone', 'Postal Code'],
    ['state', 'State Code'],
    ['lga', 'LGA Code'],
    ['kind', 'Kind'],
    ['originalDocumentNo', 'Original Invoice No'],
    ['itemRef', 'Item No'],
    ['name', 'Description'],
    ['hsCode', 'HS Code'],
    ['productCategory', 'Product Category'],
    ['quantity', 'Quantity'],
    ['unit', 'Unit'],
    ['unitPrice', 'Unit Price'],
    ['vatPercent', 'VAT %'],
]
const TEMPLATE_EXAMPLE = [
    ['INV-0001', 'Invoice', '2026-10-12', '2026-11-11', 'C001', 'Alpha Stores Ltd', '12345678-0001', 'accounts@alpha.example', '12 Market Road', 'Port Harcourt', '500101', 'NG-RI', 'NG-RI-PHC', 'B2B', '', 'FG-75CL', 'Bottled water 75cl', '2201.10', 'Mineral waters', 2000, 'EA', 50, 7.5],
    ['INV-0001', 'Invoice', '2026-10-12', '', 'C001', '', '', '', '', '', '', '', '', '', '', 'FG-DISP', 'Dispenser bottle 19L', '3923.30', 'Bottles and flasks', 20, 'EA', 700, 7.5],
    ['CN-0001', 'Credit Note', '2026-10-13', '', 'C001', 'Alpha Stores Ltd', '12345678-0001', 'accounts@alpha.example', '12 Market Road', 'Port Harcourt', '500101', 'NG-RI', 'NG-RI-PHC', 'B2B', 'INV-0001', 'FG-75CL', 'Bottled water 75cl', '2201.10', 'Mineral waters', 100, 'EA', 50, 7.5],
]
const TEMPLATE_NOTES = [
    ['How to fill this in'],
    ['One row for each line of an invoice. Rows with the same Document No belong to one invoice.'],
    ['Customer details are read from the first row of each invoice. Later rows can leave them blank.'],
    ['Type is Invoice or Credit Note. A credit note names the invoice it corrects under Original Invoice No.'],
    ['Kind is B2B, B2G or B2C. A B2C customer needs no TIN or address.'],
    ['Unit is a standard unit code such as EA, KGM or LTR. VAT % is 7.5 or 0.'],
    ['Anything left blank that NRS needs is listed after the upload, so it can be filled in on the fix screen.'],
]

const squash = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9%]/g, '')

/**
 * Turns the rows of a sheet into invoices. `rows` is the sheet as arrays,
 * heading row first. Columns are found by their heading, in any order, and
 * headings the template does not have are ignored.
 */
export const rowsToInvoices = (rows) => {
    const headerAt = rows.findIndex((row) => row.some((cell) => squash(cell) === 'documentno'))
    if (headerAt === -1) return { invoices: [], problems: ['No "Document No" heading was found. Start from the template.'] }
    const position = Object.fromEntries(IMPORT_COLUMNS.map(([field, heading]) => [field, rows[headerAt].findIndex((cell) => squash(cell) === squash(heading))]))
    const read = (row, field) => (position[field] === -1 ? '' : row[position[field]])
    const text = (row, field) => String(read(row, field) ?? '').trim()
    const byNumber = new Map()
    const problems = []
    rows.slice(headerAt + 1).forEach((row, index) => {
        const documentNo = text(row, 'documentNo')
        if (!documentNo) return
        const docType = /credit/i.test(text(row, 'docType')) ? 'creditNote' : 'invoice'
        const key = `${docType}|${documentNo}`
        if (!byNumber.has(key)) {
            const issueDate = readDate(read(row, 'issueDate'))
            if (!issueDate) problems.push(`Row ${headerAt + index + 2}: ${documentNo} has no readable date.`)
            byNumber.set(key, {
                documentNo,
                docType,
                issueDate: issueDate || '',
                dueDate: readDate(read(row, 'dueDate')) || '',
                kind: text(row, 'kind').toUpperCase(),
                originalDocumentNo: text(row, 'originalDocumentNo'),
                buyer: { ref: text(row, 'buyerRef'), name: text(row, 'buyerName'), tin: text(row, 'buyerTin'), email: text(row, 'buyerEmail'), street: text(row, 'street'), city: text(row, 'city'), postalZone: text(row, 'postalZone'), state: text(row, 'state'), lga: text(row, 'lga') },
                lines: [],
            })
        }
        const quantity = readAmount(read(row, 'quantity'))
        if (!quantity) return
        const vat = read(row, 'vatPercent')
        byNumber.get(key).lines.push({
            itemRef: text(row, 'itemRef'),
            name: text(row, 'name'),
            hsCode: text(row, 'hsCode'),
            productCategory: text(row, 'productCategory'),
            quantity,
            unit: text(row, 'unit'),
            unitPrice: readAmount(read(row, 'unitPrice')) || 0,
            ...(vat === '' || vat === null || vat === undefined ? {} : { vatPercent: readAmount(vat) || 0 }),
        })
    })
    return { invoices: [...byNumber.values()].filter((invoice) => invoice.issueDate), problems }
}

export const readSpreadsheet = async (file) => {
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
    return rowsToInvoices(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: '' }))
}

export const downloadTemplate = () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([IMPORT_COLUMNS.map(([, heading]) => heading), ...TEMPLATE_EXAMPLE]), 'Invoices')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(TEMPLATE_NOTES), 'How to fill this in')
    XLSX.writeFile(book, 'e-invoice-template.xlsx')
}

// ------------------------------------------------------- Stamped invoice ----

const money = (value) => formatValue(value, 'money')

/**
 * The printed invoice, with the NRS reference and QR code once it has been
 * cleared. Built from the mapped data that was sent, so the paper and the
 * record at NRS say the same thing. Before clearing it is marked as a draft,
 * since an invoice without a reference is not yet a tax invoice.
 */
export const printInvoice = ({ document: doc, seller, qrImage }) => {
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    const write = penFor(pdf)
    const margin = 12
    const right = pdf.internal.pageSize.getWidth() - margin
    const sent = doc.payload || {}
    const buyer = sent.accounting_customer_party || { party_name: doc.buyerName, postal_address: {} }
    const cleared = doc.status === 'signed'
    const title = doc.docType === 'creditNote' ? 'CREDIT NOTE' : 'TAX INVOICE'

    let y = drawHeading(pdf, {
        company: {
            name: String(seller?.name || '').trim(),
            address: [seller?.street, seller?.city].filter(Boolean).join(', '),
            email: [seller?.tin ? `TIN: ${seller.tin}` : '', seller?.telephone, seller?.email].filter(Boolean).join('   '),
        },
        title: cleared ? title : `${title} (DRAFT)`,
        lines: [`No: ${doc.documentNo}`, `Date: ${doc.issueDate}`, sent.due_date ? `Due: ${sent.due_date}` : '', sent.billing_reference?.[0]?.irn ? `Corrects: ${sent.billing_reference[0].irn}` : ''],
        margin,
    })
    const address = buyer.postal_address || {}
    y = drawFacts(pdf, [['Bill to', buyer.party_name], ['TIN', buyer.tin], ['Address', [address.street_name, address.city_name].filter(Boolean).join(', ')], ['Email', buyer.email]], y, { margin }) + 3

    const lines = doc.invoice?.lines || []
    autoTable(pdf, {
        ...tableLook({ numeric: [false, false, true, false, true, true, true], margin, fontSize: 8 }),
        startY: y,
        head: [['Item', 'Description', 'Quantity', 'Unit', 'Price', 'Amount', 'VAT']],
        body: lines.map((line) => [line.itemRef, line.name, formatValue(line.quantity, 'number'), line.unitSource || line.unit, money(line.unitPrice), money(line.lineAmount), money(line.vatAmount)]),
    })

    y = pdf.lastAutoTable.finalY + 5
    const totals = sent.legal_monetary_total
    const subtotal = totals ? totals.tax_exclusive_amount : doc.total - doc.tax
    y = drawTotals(pdf, [['Subtotal', money(subtotal)], ['VAT', money(doc.tax)], [`Total (${doc.currency})`, money(totals ? totals.payable_amount : doc.total)]], y, { margin })

    // The stamp sits at the foot, moved to a new page if the lines ran long.
    if (y > pdf.internal.pageSize.getHeight() - 60) { pdf.addPage(); y = 14 }
    pdf.setDrawColor(...LINE)
    pdf.setLineWidth(0.3)
    pdf.line(margin, y, right, y)
    y += 5
    if (cleared) {
        if (qrImage) pdf.addImage(qrImage, 'PNG', margin, y, 34, 34)
        const x = qrImage ? margin + 39 : margin
        const width = right - x
        write('Cleared by the Nigeria Revenue Service', x, y + 5, { size: 10, bold: true })
        write(`Invoice reference (IRN): ${doc.irn}`, x, y + 11, { width })
        if (doc.signedAt) write(`Cleared on ${new Date(doc.signedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`, x, y + 20)
        write(qrImage ? 'Scan the code with the MBS 360 app to check this invoice.' : 'The QR code could not be made. Load the keys file on the setup page.', x, y + 26, { color: SOFT, width })
    } else {
        write('This document has not been cleared by the Nigeria Revenue Service yet and is not a tax invoice.', margin, y + 4, { width: right - margin })
    }
    numberPages(pdf, `${title} ${doc.documentNo}`, { margin })
    pdf.save(`${fileName(doc.documentNo)}.pdf`)
}
