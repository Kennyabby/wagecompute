import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { loadPdfImage, fitImageBox } from '../../utils/pdfLogo';
import { letterheadFor } from '../../utils/exportAddress';
import { drawFacts, drawFigures, drawHeading, drawSignature, drawTotals, exact, fileName, INK, numberPages, penFor, printedOn, tableLook } from '../../utils/pdfStyle';

const text = (value) => (value === undefined || value === null ? '' : String(value));
const whole = (value) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export async function exportReceiptsTableToPDF({ payPointAccounts, dbName, filteredReceipts, filter, resultCount, employees, grouped = false, logoUrl = null }) {
  const letterhead = await letterheadFor({}, {}, `${dbName} Payment Receipts Report`);
  if (!letterhead) return false;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const groups = grouped ? filteredReceipts : [{ receiptNum: null, group: filteredReceipts }];
  const sumOf = (list) => list.reduce((sum, receipt) => sum + Number(receipt.paymentAmount || 0), 0);
  const totalAmount = groups.reduce((sum, { group }) => sum + sumOf(group), 0);
  const named = (id) => {
    const person = id && (employees || []).find((entry) => String(entry.i_d) === String(id) || String(entry.id) === String(id));
    const name = person ? person.name || person.fullName || [person.firstName, person.lastName].filter(Boolean).join(' ') : '';
    return name ? `${id} (${name})` : text(id);
  };
  const ticked = (value, names) => (Array.isArray(value) ? value : [value]).filter(Boolean).map((entry) => names?.[entry] || entry).join(', ');

  const rows = [];
  const strong = new Set();
  // The note belongs to the session, so it prints once, beside its first payment.
  const withNotes = groups.some(({ group }) => group.some((receipt) => receipt.sessionNote));
  const told = new Set();
  const noteOnce = (receipt) => {
    if (!receipt.sessionNote || told.has(receipt.sessionId)) return '';
    told.add(receipt.sessionId);
    return text(receipt.sessionNote);
  };
  groups.forEach(({ receiptNum, group }) => {
    group.forEach((receipt) => rows.push([
      text(receipt.paymentModule).toUpperCase(),
      payPointAccounts[receipt.paymentPoint] || text(receipt.paymentPoint),
      whole(receipt.paymentAmount),
      text(receipt.paymentReceipt),
      new Date(receipt.paymentDate).toLocaleDateString('en-GB'),
      named(receipt.paymentHandler),
      text(receipt.paymentFor),
      named(receipt.paymentApprover),
      ...(withNotes ? [noteOnce(receipt)] : []),
    ]));
    if (!grouped) return;
    strong.add(rows.length);
    rows.push([`Receipt ${receiptNum}`, 'Subtotal', whole(sumOf(group)), '', '', '', '', '']);
  });
  strong.add(rows.length);
  rows.push(['Total', '', whole(totalAmount), '', '', '', '', '']);

  let y = drawHeading(doc, {
    company: { ...letterhead, name: letterhead.name || dbName },
    logo: await loadPdfImage(logoUrl),
    title: 'Payment Receipts Report',
    lines: [filter.from || filter.to ? `${filter.from || 'The start'} to ${filter.to || 'today'}` : 'Every date', printedOn()],
    filters: [
      ['Paypoint', ticked(filter.paypoint, payPointAccounts)], ['Module', ticked(filter.module)], ['Handler', ticked(filter.handler)],
      ['Receipt', filter.receipt], ['Approved by', ticked(filter.approver)], ['Order no.', filter.order], ['Session ID', filter.session],
    ],
  });
  y = drawFigures(doc, [['Receipts', whole(resultCount)], ['Total amount (Naira)', whole(totalAmount)]], y, { across: 4 });
  autoTable(doc, {
    ...tableLook({ numeric: [false, false, true], strong: (index) => strong.has(index) }),
    head: [['Module', 'Paypoint', 'Amount', 'Receipt #', 'Date', 'Handler', 'For', 'Approved By', ...(withNotes ? ['Why the session ended short'] : [])]],
    body: rows,
    startY: y,
  });
  numberPages(doc, `${dbName}, payment receipts report`);
  doc.save('payment_receipts_report.pdf');
  return true;
}

export async function exportSummaryMatrixToPDF({
  summary,
  payPointAccounts = {},
  title = 'Summary by Module and Paypoint',
  filters = {},
  logoUrl = null
}) {
  const letterhead = await letterheadFor({}, {}, title);
  if (!letterhead) return false;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const paypoints = summary.paypoints || [];
  const rows = (summary.modules || []).map((name) => [text(name).toUpperCase(), ...paypoints.map((point) => whole(summary.matrix?.[name]?.[point])), whole(summary.rowTotals?.[name])]);
  rows.push(['Column total', ...paypoints.map((point) => whole(summary.colTotals?.[point])), whole(summary.grandTotal)]);

  const startY = drawHeading(doc, {
    company: letterhead,
    logo: await loadPdfImage(logoUrl),
    title,
    lines: [filters.from || filters.to ? `${filters.from || 'The start'} to ${filters.to || 'today'}` : 'Every date', printedOn()],
  });
  autoTable(doc, {
    ...tableLook({ numeric: [false, ...paypoints.map(() => true), true], totals: 1, rows: rows.length, fontSize: paypoints.length > 8 ? 7 : 8.5 }),
    head: [['Module', ...paypoints.map((point) => payPointAccounts[point] || point), 'Row total']],
    body: rows,
    startY,
    // More paypoints than fit carry on over further pages, beside the module.
    horizontalPageBreak: paypoints.length > 12,
    horizontalPageBreakRepeat: 0,
  });
  numberPages(doc, [letterhead.name, title].filter(Boolean).join(', '));
  doc.save('payment_receipts_summary.pdf');
  return true;
}

/**
 * A purchase or expense document: who it is from, what it is about, its lines
 * and what they come to. facts and lines as drawFacts and autoTable take them;
 * total is left out on a paper that carries no amounts.
 */
const saveDocument = async ({ title, letterhead, companyRecord, fetchServer, server, approval, documentNo, date, facts, head, numeric, body, empty, total, less = [], note }) => {
  // The company profile as it is now, so the logo and signature are current.
  let profile = null;
  try {
    if (fetchServer && server) {
      const resp = await fetchServer('POST', {}, 'getCompanyProfile', server);
      if (resp && !resp.err && resp.record) profile = resp.record;
    }
  } catch (e) { /* what the page already knows is used */ }
  const [logo, signature] = await Promise.all([loadPdfImage(profile?.logoUrl || companyRecord?.logoUrl), loadPdfImage(profile?.signatureUrl || companyRecord?.signatureUrl)]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const write = penFor(doc);
  const margin = 12;
  let y = drawHeading(doc, { company: { ...letterhead, name: companyRecord.name || '' }, logo, title, lines: [documentNo ? `No. ${documentNo}` : '', date ? `Date ${date}` : '', printedOn()], margin });
  y = drawFacts(doc, [...facts, ['Approved by', approval?.approved ? approval.approvedBy : '']], y, { margin }) + 3;
  autoTable(doc, {
    ...tableLook({ numeric, margin }),
    head: [head],
    body: body.length ? body : [[{ content: empty, colSpan: head.length }]],
    startY: y,
  });
  y = doc.lastAutoTable.finalY + 5;
  if (total !== undefined) y = drawTotals(doc, [...less, ['Grand total (Naira)', exact(total)]], y, { margin });
  if (note) write(note, margin, y - 8, { size: 11, bold: true, color: INK });

  if (y > doc.internal.pageSize.getHeight() - 48) { doc.addPage(); y = 14; }
  y += 22;
  if (approval?.approved && signature) {
    try {
      const { w, h } = fitImageBox(signature, 40, 16);
      doc.addImage(signature.dataUrl, signature.format, margin, y - h - 1, w, h);
    } catch (e) { /* A picture the PDF cannot hold is left out. */ }
  }
  drawSignature(doc, margin, y, 78, 'AUTHORIZED SIGNATURE');
  numberPages(doc, [companyRecord.name, title, documentNo].filter(Boolean).join(', '), { margin });
  doc.save(`${fileName(`${title.toUpperCase()} ${date || 'DOCUMENT'}`).replace(/\s/g, '_')}.pdf`);
  return true;
};

const reachOf = (companyRecord) => ({ address: '', phone: companyRecord.phone || companyRecord.mobile || '', email: companyRecord.email || '' });

export async function exportPurchaseDocumentToPDF({
  type = 'purchaseOrder',
  title = 'PURCHASE DOCUMENT',
  companyRecord = {},
  fields = {},
  entries = [],
  purchaseDate = '',
  curApproval = null,
  getDate = (value) => value || '',
  server = null,
  fetchServer = null,
  // Facts the page knows and the record alone does not, such as people
  // named beside their IDs. Left out by callers that have none.
  moreFacts = []
}) {
  const letterhead = await letterheadFor(reachOf(companyRecord), { location: fields.location }, title);
  if (!letterhead) return false;
  // A GRN records what was received and carries no amounts. The PO (what was
  // ordered) and the invoice (what is being billed for) do.
  const isGrn = type === 'grn';
  const lines = (Array.isArray(entries) ? entries : []).filter((entry) => entry && (entry.quantity || entry.totalCost || entry.baseQuantity));
  const unit = fields.purchaseUOM || '';
  const sum = lines.reduce((total, entry) => total + Number(entry.totalCost || 0), 0);
  return saveDocument({
    title, letterhead, companyRecord, fetchServer, server,
    approval: curApproval,
    documentNo: text(fields.documentNo || fields.productsRef || fields.purchaseReference || curApproval?.createdAt),
    date: text(getDate(purchaseDate || fields.postingDate || '')),
    facts: [
      ['Vendor', fields.purchaseVendor || fields.vendorName],
      ['Department', fields.purchaseDepartment],
      ['Quantity', fields.purchaseQuantity ? `${fields.purchaseQuantity} ${unit}`.trim() : ''],
      ['Total amount', isGrn || !fields.purchaseAmount ? '' : whole(fields.purchaseAmount)],
      ...(Array.isArray(moreFacts) ? moreFacts : []),
    ],
    head: ['Product', 'Product ID', 'Qty', 'UOM', ...(isGrn ? [] : ['Unit Cost', 'Total'])],
    numeric: [false, false, true, false, true, true],
    body: lines.map((entry) => {
      const quantity = entry.quantity || entry.baseQuantity || '';
      const cost = Number(entry.totalCost || 0);
      return [
        text(entry.name || entry.productName), text(entry.productId || entry.i_d), text(quantity), text(entry.purchaseUom || entry.purchaseUOM || unit),
        ...(isGrn ? [] : [quantity && cost ? exact(cost / Number(quantity)) : '-', exact(cost)]),
      ];
    }),
    empty: 'No purchase entries available for this document.',
    total: isGrn ? undefined : sum || fields.purchaseAmount,
  });
}

// The same paper for an expense: free-text lines with a quantity and a price.
// An 'expenseInvoice' also says how it was paid; an 'expensePO' cannot, since
// nothing has been paid when it is raised.
export async function exportExpenseDocumentToPDF({
  type = 'expensePO',
  title = 'PURCHASE ORDER',
  companyRecord = {},
  fields = {},
  entries = [],
  expenseDate = '',
  curApproval = null,
  getDate = (value) => value || '',
  server = null,
  fetchServer = null,
  // Extra [name, value] facts from the page, such as who handled it by name
  // and the date of each stage.
  moreFacts = []
}) {
  const letterhead = await letterheadFor(reachOf(companyRecord), {}, title);
  if (!letterhead) return false;
  const paid = type === 'expenseInvoice';
  const named = (moreFacts || []).some(([name]) => name === 'Handled by');
  const legs = Array.isArray(fields.paymentMethods) && fields.paymentMethods.length ? fields.paymentMethods : [];
  const lines = (Array.isArray(entries) ? entries : []).filter((entry) => entry && (entry.description || entry.quantity || entry.unitPrice));
  const amountOf = (entry) => (Number(entry.quantity) || 0) * (Number(entry.unitPrice) || 0);
  return saveDocument({
    title, letterhead, companyRecord, fetchServer, server,
    approval: curApproval,
    documentNo: text(fields.documentNo || fields.createdAt || curApproval?.createdAt),
    date: text(getDate(expenseDate || fields.postingDate || '')),
    facts: [
      ['Vendor or payee', fields.expensesVendor],
      ['Department', fields.expensesDepartment],
      ['Category', fields.expenseCategory],
      ['Handler', named ? '' : fields.expensesHandler],
      ['Payment method', paid ? (legs.length > 1 ? legs.map((leg) => leg.payPoint).filter(Boolean).join(', ') : fields.expensesBank) : ''],
      ['Total amount', whole(fields.expensesAmount)],
      ...(moreFacts || []),
    ],
    head: ['Description', 'Qty', 'Unit Price', 'Amount'],
    numeric: [false, true, true, true],
    body: lines.map((entry) => [text(entry.description), whole(entry.quantity), exact(entry.unitPrice), exact(amountOf(entry))]),
    empty: 'No item lines available for this document.',
    total: lines.reduce((sum, entry) => sum + amountOf(entry), 0) || fields.expensesAmount || 0,
    note: paid ? 'PAID' : '',
  });
}

/**
 * A quote, order, invoice, shipment, bill or payment from Customers and
 * Vendors. facts are [name, value] pairs the page has worked out, such as
 * who it is for as Name (ID) and what it was made from. A payment prints as
 * a receipt with one line.
 */
export async function exportPartnerDocumentToPDF({ title, companyRecord = {}, doc = {}, documentNo = '', facts = [], payment = false, server = null, fetchServer = null }) {
  const letterhead = await letterheadFor(reachOf(companyRecord), { location: (doc.lines || []).map((line) => line.location).filter(Boolean) }, title);
  if (!letterhead) return false;
  const lines = Array.isArray(doc.lines) ? doc.lines : [];
  const credited = doc.creditNote?.of || [];
  // What a VAT invoice has to show (Nigeria Tax Act s.152) beside the names,
  // address, number and date every document already carries.
  const { vat } = doc;
  const vatFacts = vat ? [[doc.billNo ? '' : 'Our tax ID', doc.billNo ? '' : vat.taxId], ['Our registration number', doc.billNo ? '' : vat.registrationNo], [doc.billNo ? 'Vendor tax ID' : 'Customer tax ID', doc.customerTaxId || doc.vendorTaxId]] : [];
  const kinds = { zero: 'Zero rated, no VAT', exempt: 'Exempt, no VAT' };
  const vatRows = vat ? [['Before VAT', exact(vat.net)], ...(vat.lines || []).filter((line) => line.net || line.tax).map((line) => (line.type === 'standard' ? [`VAT at ${line.rate}%`, exact(line.tax)] : [kinds[line.type] || line.type, exact(line.net)])), ...(doc.vatWithheld ? [['VAT kept back for the tax office', `-${exact(doc.vatWithheld)}`]] : [])] : [];
  return saveDocument({
    title, letterhead, companyRecord, fetchServer, server,
    approval: null,
    documentNo: text(documentNo),
    date: text(doc.postingDate),
    facts: [...facts, ...(doc.creditNote ? [['Credits invoice', doc.creditNote.invoiceNo], ['Customer tax ID', doc.customerTaxId], ['Why', doc.notes]] : []), ...vatFacts],
    head: payment ? ['For', 'Method', 'Amount'] : ['Description', 'Sold from', 'Qty', 'Unit Price', 'Discount', vat ? 'VAT' : 'Tax', 'Amount'],
    numeric: payment ? [false, false, true] : [false, false, true, true, true, true, true],
    body: credited.length ? credited.map((line) => [text(line.description), line.quantity ? `${whole(line.quantity)} credited` : 'Price', exact(line.amount)]) : payment
      ? [[text(doc.invoiceNo || doc.billNo || (doc.sourceCollection === 'Purchase' ? 'A purchase' : 'On account')), text(doc.payPoint), exact(doc.amount)]]
      : lines.map((line) => [
        text(line.productId ? `${line.description || line.productName} (${line.productId})` : line.description),
        text(line.location || '-'),
        whole(line.quantity),
        exact(line.unitPrice),
        exact(line.discount || 0),
        line.vat ? `${exact(line.vat.tax)}${line.vat.rate ? ` (${line.vat.rate}%)` : ''}` : exact(line.tax || 0),
        exact(line.lineTotal),
      ]),
    empty: 'No lines on this document.',
    total: payment ? Number(doc.amount) || 0 : Number(doc.total) || 0,
    // Retention held back and advances recovered on a site certificate.
    less: [...vatRows, ...(!payment && doc.deductions?.length ? [['Before deductions', exact(doc.grossTotal)], ...doc.deductions.map((d) => [d.words || 'Held back', `-${exact(d.amount)}`])] : [])],
    note: '',
  });
}
