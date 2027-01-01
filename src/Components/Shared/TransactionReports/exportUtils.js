import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { loadPdfImage } from '../../../utils/pdfLogo';
import { drawFigures, drawHeading, drawSection, numberPages, printedOn, tableLook } from '../../../utils/pdfStyle';
import { letterheadFor } from '../../../utils/exportAddress';
import { HIDDEN_AMOUNT } from '../../../Resources/openSessionSales';
import { twoDpRows } from '../../../Resources/twoDp';

// Helper function to format currency
const formatCurrency = (amount) => {
    return parseFloat(amount || 0).toLocaleString('en-US', {
        style: 'currency',
        currency: 'NGN',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
};

// An amount left out of an open session says so; a zero would read as no sales.
const money = (amount, hidden) => (hidden ? HIDDEN_AMOUNT : formatCurrency(amount));

// Helper function to format date
const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleString();
};

const whyShort = (session) => session.shortfallNote || (session.shortfallNoteMissing ? 'No note was given' : '');

export const exportToExcel = async (data, filename, where = {}, company = {}) => {
    try {
        const letterhead = await letterheadFor(company, where, filename);
        if (!letterhead) return false;
        // Create a new workbook
        const wb = XLSX.utils.book_new();
        // This workbook is all data sheets, so the letterhead has one of its own.
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[letterhead.name || ''], [letterhead.address || ''], [`Phone: ${letterhead.phone || ''}`], [`Email: ${letterhead.email || ''}`]]), 'Report');
        
        // 1. Sessions Sheet
        if (data.sessions && data.sessions.length > 0) {
            const sessionsData = data.sessions.map(session => ({
                'Session ID': session.i_d,
                'Start Time': formatDate(session.start),
                'End Time': session.end ? formatDate(session.end) : 'Active',
                'Employee': session.employee_id,
                'Status': session.active ? 'Active' : 'Ended',
                'Opening Cash': money(session.openingCash, session.salesHidden),
                'Closing Cash': money(session.closingCash, session.salesHidden),
                'Total Sales': money(session.totalSales, session.salesHidden),
                'Total Cash': money(session.totalCash, session.salesHidden),
                'Total Card': money(session.totalCard, session.salesHidden),
                'Total Transfers': money(session.totalTransfers, session.salesHidden),
                'Shortage': money(session.shortage, session.salesHidden),
                'Short by': session.end ? money(Number(session.debtDue || 0) + Number(session.shortfall || 0), session.salesHidden) : '',
                'Why it ended short': whyShort(session)
            }));
            
            const wsSessions = XLSX.utils.json_to_sheet(twoDpRows(sessionsData));
            XLSX.utils.book_append_sheet(wb, wsSessions, 'Sessions');
        }

        // 2. Orders Sheet
        if (data.orders && data.orders.length > 0) {
            const ordersData = data.orders.map(order => ({
                'Order #': order.orderNumber,
                'Date': formatDate(order.createdAt),
                'Status': order.status,
                'Total': money(order.totalSales, order.amountHidden),
                'Payment Method': order.paymentHidden ? HIDDEN_AMOUNT : (order.paymentMethod || 'N/A'),
                'Table': order.tableId || 'N/A',
                'Employee': order.handlerId,
                'Session ID': order.sessionId,
                'Items Count': order.items ? order.items.length : 0,
                'Delivery Status': order.delivery || 'N/A',
                'Notes': order.notes || ''
            }));
            
            const wsOrders = XLSX.utils.json_to_sheet(twoDpRows(ordersData));
            XLSX.utils.book_append_sheet(wb, wsOrders, 'Orders');
        }

        // 3. Inventory Transactions Sheet
        if (data.inventoryTransactions && data.inventoryTransactions.length > 0) {
            const inventoryData = data.inventoryTransactions.map(trans => ({
                'Product': trans.name,
                'SKU': trans.productId || 'N/A',
                'Quantity': trans.quantity,
                'Unit Price': formatCurrency(trans.salesPrice),
                'Total': formatCurrency(trans.totalSales),
                'Type': trans.documentType || 'N/A',
                'Date': formatDate(trans.createdAt),
                'Order #': trans.orderNumber || 'N/A',
                'Location': trans.location || 'N/A',
                'Handler': trans.handlerId || 'N/A'
            }));
            
            const wsInventory = XLSX.utils.json_to_sheet(twoDpRows(inventoryData));
            XLSX.utils.book_append_sheet(wb, wsInventory, 'Inventory');
        }

        // 4. Order Items Sheet (if available)
        if (data.orders && data.orders.some(order => order.items && order.items.length > 0)) {
            const orderItemsData = [];
            data.orders.forEach(order => {
                if (order.items && order.items.length > 0) {
                    order.items.forEach(item => {
                        orderItemsData.push({
                            'Order #': order.orderNumber,
                            'Product': item.name,
                            'Quantity': item.quantity,
                            'Unit Price': money(item.salesPrice, order.amountHidden),
                            'Total': money(item.totalSales || item.quantity * (item.salesPrice || 0), order.amountHidden),
                            'Category': item.category || 'N/A',
                            'Notes': item.notes || ''
                        });
                    });
                }
            });
            
            if (orderItemsData.length > 0) {
                const wsOrderItems = XLSX.utils.json_to_sheet(twoDpRows(orderItemsData));
                XLSX.utils.book_append_sheet(wb, wsOrderItems, 'Order Items');
            }
        }

        // Save the file
        XLSX.writeFile(wb, `${filename}.xlsx`);
        return true;
    } catch (error) {
        console.error('Error exporting to Excel:', error);
        return false;
    }
};

export const exportToPDF = async (data, filename, type = 'sales', logoUrl = null, where = {}) => {
    try {
        const letterhead = await letterheadFor({}, where, filename);
        if (!letterhead) return false;
        // Create a new PDF document
        const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4'
        });

        const title = `${type === 'sales' ? 'POS' : 'Delivery'} Transaction Report`;
        let y = drawHeading(doc, { company: letterhead, logo: await loadPdfImage(logoUrl), title, lines: [printedOn()] });
        const orders = data.orders || [];
        const sessions = data.sessions || [];
        const totalSales = orders.reduce((sum, order) => sum + (order.paymentHidden ? 0 : (order.totalSales || 0)), 0);
        y = drawFigures(doc, [
            ['Sessions', sessions.length.toLocaleString()],
            ['Orders', orders.length.toLocaleString()],
            [data.hiddenSessions ? `Sales, without ${data.hiddenSessions} open session${data.hiddenSessions === 1 ? '' : 's'}` : 'Total sales', formatCurrency(totalSales)],
        ], y);
        const table = (heading, head, body) => {
            if (!body.length) return;
            y = drawSection(doc, heading, y);
            autoTable(doc, { ...tableLook({ numeric: head.map((name, index) => index === head.length - 1) }), head: [head], body, startY: y });
            y = doc.lastAutoTable.finalY + 8;
        };
        table('Sessions', ['ID', 'Date', 'Employee', 'Status', 'Total Sales'], sessions.map(session => [
            String(session.i_d || ''),
            new Date(session.start).toLocaleDateString(),
            session.employee_id?.split('@')[0] || 'N/A',
            session.active ? 'Active' : 'Ended',
            money(session.totalSales || 0, session.salesHidden)
        ]));
        table('Sessions that ended short', ['ID', 'Employee', 'Why it ended short', 'Short by'], sessions.filter((session) => whyShort(session)).map((session) => [
            String(session.i_d || ''),
            session.employee_id?.split('@')[0] || 'N/A',
            whyShort(session),
            money(Number(session.debtDue || 0) + Number(session.shortfall || 0), session.salesHidden)
        ]));
        table('Orders', ['Order #', 'Date', 'Employee', 'Status', 'Total'], orders.map(order => [
            `#${order.orderNumber}`,
            new Date(order.createdAt).toLocaleDateString(),
            order.handlerId?.split('@')[0] || 'N/A',
            order.status,
            money(order.totalSales || 0, order.amountHidden)
        ]));
        numberPages(doc, [letterhead.name, title].filter(Boolean).join(', '));

        // Save the PDF
        doc.save(`${filename}.pdf`);
        return true;
    } catch (error) {
        console.error('Error exporting to PDF:', error);
        return false;
    }
};
