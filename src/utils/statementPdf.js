import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadPdfImage } from './pdfLogo'
import { letterheadFor } from './exportAddress'
import { drawFacts, drawFigures, drawHeading, drawSection, drawTotals, exact, fileName, numberPages, printable, printedOn, tableLook } from './pdfStyle'

/**
 * A customer's statement of account, as the server worked it out. False when
 * the address prompt was cancelled.
 */
export const statementPdf = async (statement, company) => {
    const letterhead = await letterheadFor(company, {}, 'Statement of account')
    if (!letterhead) return false
    const doc = new jsPDF({ unit: 'mm', format: 'a4' })
    const logo = await loadPdfImage(letterhead.logoUrl)
    const { customer, ageing } = statement
    const table = (head, body, numeric, startY, totals = 0) => {
        autoTable(doc, { head: [head], body: body.map((row) => row.map(printable)), startY, ...tableLook({ numeric, rows: body.length, totals }) })
        return doc.lastAutoTable.finalY + 6
    }
    let y = drawHeading(doc, { company: letterhead, logo, title: 'STATEMENT OF ACCOUNT', lines: [`${statement.from} to ${statement.to}`, printedOn()] })
    y = drawFacts(doc, [['Customer', customer.customerNo ? `${customer.name} (${customer.customerNo})` : customer.name], ['Address', customer.address], ['Email', customer.email]], y) + 3
    y = drawFigures(doc, [['Opening balance', exact(statement.opening)], ['Invoiced', exact(statement.charged)], ['Paid and credited', exact(statement.paid)], ['Closing balance', exact(statement.closing)]], y, { across: 4 })
    y = table(['Date', 'Document', 'What', 'Due', 'Charged', 'Paid', 'Balance'], [
        [statement.from, '', 'Opening balance', '', '', '', exact(statement.opening)],
        ...statement.rows.map((r) => [r.date, r.documentNo, r.detail ? `${r.what}. ${r.detail}` : r.what, r.dueDate, r.charged ? exact(r.charged) : '', r.paid ? exact(r.paid) : '', exact(r.balance)]),
    ], [false, false, false, false, true, true, true], y)
    if (statement.fleet?.length) {
        y = drawSection(doc, 'Vehicles', y)
        y = table(['Date', 'Vehicle', 'Driver', 'Order', 'Amount'], [...statement.fleet.map((f) => [f.day, f.plate, f.driver || '-', f.orderNumber, exact(f.amount)]), ['', '', '', 'Total', exact(statement.fleetTotal)]], [false, false, false, false, true], y, 1)
    }
    y = drawSection(doc, 'How long it has been owed', y)
    y = table(['Not due yet', '1 to 30 days late', '31 to 60 days', '61 to 90 days', 'Over 90 days'], [[ageing.notDue, ageing.days1to30, ageing.days31to60, ageing.days61to90, ageing.over90].map(exact)], [true, true, true, true, true], y)
    drawTotals(doc, [...(statement.credit ? [['Paid in advance', exact(statement.credit)]] : []), ['Balance owed', exact(statement.closing)]], y)
    numberPages(doc, `${letterhead.name || ''}, statement for ${customer.name}`)
    doc.save(`${fileName(`Statement ${customer.name} ${statement.from} to ${statement.to}`)}.pdf`)
    return true
}
