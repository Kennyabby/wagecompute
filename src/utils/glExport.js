// Shared General Ledger export, used by both the Journals-tab GL table and
// the Chart-of-Accounts per-account drill-down, so both produce identical
// reports (same columns, same "Filters Applied" summary) rather than two
// independently-drifting exporters.
import { generateExcel, generatePDF } from './exportUtils';

export const GL_EXPORT_COLUMNS = [
    { name: 'Posting Date', reference: 'postingDate' },
    { name: 'Document No', reference: 'documentNo' },
    { name: 'Reference', reference: 'reference' },
    { name: 'Description', reference: 'desc' },
    { name: 'Source', reference: 'source' },
    { name: 'Document Type', reference: 'documentType' },
    { name: 'Entry Type', reference: 'entryType' },
    { name: 'Handler Id', reference: 'handlerId' },
    { name: 'Account Code', reference: 'accountCode' },
    { name: 'Account Name', reference: 'accountName' },
    { name: 'Account Type', reference: 'accountType' },
    { name: 'Debit', reference: 'debit', numeric: true },
    { name: 'Credit', reference: 'credit', numeric: true },
    { name: 'Bal Account Code', reference: 'balAccountCode' },
    { name: 'Bal Account Type', reference: 'balAccountType' },
    { name: 'Reversed', reference: 'reversedLabel' },
];

const columnsFor = (rows) => (rows?.[0]?.costLineWords ? GL_EXPORT_COLUMNS.flatMap((c) => (c.reference === 'debit' ? [{ name: 'Cost Lines', reference: 'costLineWords' }, c] : [c])) : GL_EXPORT_COLUMNS);

const toExportRow = (row = {}) => ({
    ...row,
    reversedLabel: row.reversedAt ? 'Yes' : 'No',
});

export const exportGlToExcel = async (rows, companyInfo, dateRange, filtersSummary = {}, reportTitle = 'General Ledger') => {
    const exportRows = (rows || []).map(toExportRow);
    return generateExcel(exportRows, columnsFor(rows), companyInfo, dateRange, reportTitle, filtersSummary);
};

export const exportGlToPDF = async (rows, baseInfo, dateRange, filtersSummary = {}, reportTitle = 'General Ledger') => {
    const exportRows = (rows || []).map(toExportRow);
    // A line has a debit or a credit, so the side that is nothing stays blank.
    const blankZero = (row) => ({ ...row, debit: Number(row.debit) ? row.debit : '', credit: Number(row.credit) ? row.credit : '' });
    const sum = (key) => exportRows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
    return generatePDF(
        [...exportRows.map(blankZero), { postingDate: 'Total', debit: sum('debit'), credit: sum('credit') }],
        columnsFor(rows), baseInfo || {}, dateRange, reportTitle, filtersSummary, { totalsRow: true },
    );
};
