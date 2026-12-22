import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadPdfImage } from '../../utils/pdfLogo'
import {
    DEEP, INK, LINE, SOFT, TINT, WHITE,
    drawFacts, drawFigures, drawHeading, drawSection, fileName, numberPages, penFor, printable, printedOn, tableLook,
} from '../../utils/pdfStyle'
import { SERIES_COLORS } from './BCChart'
import { formatCompact, formatKpi, formatPeriod, formatValue } from './bcFormat'

// The dashboard on A4 portrait pages, section by section in the order the
// page shows them, with the filters at the top and where to focus at the
// end. Charts are drawn as lines and bars, so they stay sharp when printed
// and need no screenshot of the page. Every block checks the room left on
// the page first and starts a new one when it would not fit, so nothing is
// cut through at the bottom edge.

const MARGIN = 12
const TOP = 14
const FOOT = 16
const TONES = {
    act: { label: 'Act on this', color: [163, 58, 42] },
    watch: { label: 'Keep an eye on', color: [166, 124, 0] },
    good: { label: 'Going well', color: [18, 128, 90] },
}
const TONE_ORDER = ['act', 'watch', 'good']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHLY_COLUMNS = [
    { key: 'revenue', label: 'Revenue' },
    { key: 'cogs', label: 'Cost of goods sold' },
    { key: 'adjustments', label: 'Inventory adjustments', optional: true },
    { key: 'otherCosts', label: 'Other costs', optional: true },
    { key: 'grossProfit', label: 'Gross profit' },
    { key: 'expenses', label: 'Expenses' },
    { key: 'netProfit', label: 'Net profit' },
]
const FINANCIAL = [
    { key: 'revenue', label: 'Total revenue' },
    { key: 'cogs', label: 'Less cost of goods sold', cogs: true },
    { key: 'adjustments', label: 'Less inventory adjustments', when: 'hasAdjustments' },
    { key: 'otherCosts', label: 'Less other costs', when: 'hasOtherCosts' },
    { key: 'grossProfit', label: 'Gross profit', cogs: true },
    { key: 'expenses', label: 'Less total expenses' },
    { key: 'netProfit', label: 'Net profit' },
]
const SIGN_TEXT = { start: '', add: 'Add', less: 'Less', result: 'Gives' }

const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
const colorOf = (index) => rgbOf(SERIES_COLORS[index % SERIES_COLORS.length])
const money = (value) => formatValue(value, 'money')
const percent = (value) => (value === null || value === undefined ? '' : formatValue(value, 'percent'))
const changeText = (change) => {
    if (change === null || change === undefined) return ''
    if (!change) return 'No change'
    return `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
}
const signedOf = (figure) => (figure.signed === undefined ? figure.amount : figure.signed)

/**
 * Draws the dashboard into a new A4 document and answers it.
 * options: what downloadDashboardPdf takes. logo: from loadPdfImage, or null.
 */
export const buildDashboardPdf = (options, logo = null) => {
    const { dashboard, sections = [], tiles = [], charts = [], monthly = null, frequent = [], company = {}, filters = {}, reportTitles = {} } = options
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const write = penFor(doc)
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const wide = pageWidth - MARGIN * 2
    const bottom = pageHeight - FOOT
    let y

    // The report behind an insight, by the title the reports list shows.
    const reportName = (link) => {
        const name = reportTitles[link.report] || link.report.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase())
        const params = link.params || {}
        return params.from && params.to ? `${name}, ${params.from} to ${params.to}` : name
    }

    // Lines already split to a width, drawn one by one. Handing jsPDF the
    // lines joined by line breaks printed them as one long line.
    const drawLines = (lines, x, top, { size, bold = false, color = INK, step }) => {
        lines.forEach((line, index) => write(line, x, top + index * step, { size, bold, color }))
    }
    // Starts a new page when `need` millimetres are not left on this one.
    const room = (need) => {
        if (y + need > bottom) { doc.addPage(); y = TOP }
    }
    const heading = (text, need = 30) => {
        room(need + 8)
        y = drawSection(doc, text, y + 2, { margin: MARGIN }) + 1
    }
    const subheading = (text, need = 20) => {
        room(need + 6)
        write(text, MARGIN, y + 3.5, { size: 9.5, bold: true, color: DEEP, width: wide, most: 2 })
        y += 6
    }
    // A paragraph, a few lines at a time, so a long one carries on over a page.
    const paragraph = (text, { size = 8.5, color = SOFT, x = MARGIN, width = wide, bold = false } = {}) => {
        if (!text) return
        doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size)
        const lines = doc.splitTextToSize(printable(text), width)
        const step = size * 0.42
        lines.forEach((line) => {
            room(step + 1)
            write(line, x, y + step, { size, color, bold })
            y += step
        })
        y += 2.5
    }
    const table = (head, body, { numeric = [], foot, strong, columnStyles, fontSize = 8 } = {}) => {
        room(18)
        autoTable(doc, {
            ...tableLook({ numeric, rows: body.length, strong: strong || (() => false), margin: MARGIN, fontSize }),
            margin: { left: MARGIN, right: MARGIN, top: TOP, bottom: FOOT },
            startY: y,
            head: [head],
            body,
            ...(foot ? { foot, showFoot: 'lastPage' } : {}),
            ...(columnStyles ? { columnStyles } : {}),
        })
        y = doc.lastAutoTable.finalY + 5
    }

    // ----- Charts -----
    const legend = (series, top) => {
        let x = MARGIN
        let line = top
        series.forEach((entry, index) => {
            doc.setFont('helvetica', 'normal').setFontSize(7.5)
            const label = printable(entry.label)
            const span = 5 + doc.getTextWidth(label) + 6
            if (x + span > MARGIN + wide) { x = MARGIN; line += 4.5 }
            doc.setFillColor(...colorOf(index))
            doc.rect(x, line - 2.4, 3, 3, 'F')
            write(label, x + 4.5, line, { size: 7.5, color: INK })
            x += span
        })
        return line + 3
    }
    const ticksFor = (low, high) => {
        const span = high - low || Math.abs(high) || 1
        const rough = span / 4
        const power = 10 ** Math.floor(Math.log10(rough))
        const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= rough) || rough
        const from = Math.floor(low / step) * step
        const to = Math.ceil(high / step) * step
        const ticks = []
        for (let value = from; value <= to + step / 2; value += step) ticks.push(Number(value.toPrecision(12)))
        return ticks
    }
    // Periods along the bottom, values up the side: a line chart or grouped
    // bars, as the screen draws it.
    const columnChart = (chart) => {
        const data = chart.data || []
        const series = chart.series || []
        const values = data.flatMap((row) => series.map((entry) => Number(row[entry.key]) || 0))
        const ticks = ticksFor(Math.min(0, ...values), Math.max(0, ...values))
        const low = ticks[0]
        const high = ticks[ticks.length - 1]
        const height = 52
        room(height + 22)
        const legendEnd = series.length > 1 ? legend(series, y + 3) : y
        const top = legendEnd + 2
        const left = MARGIN + 16
        const right = MARGIN + wide
        const plotWidth = right - left
        const yOf = (value) => top + height - ((value - low) / (high - low || 1)) * height
        doc.setLineWidth(0.15)
        ticks.forEach((tick) => {
            doc.setDrawColor(...(tick === 0 ? SOFT : LINE))
            doc.line(left, yOf(tick), right, yOf(tick))
            write(formatCompact(tick), left - 1.5, yOf(tick) + 1, { size: 6.5, color: SOFT, align: 'right' })
        })
        const slot = plotWidth / Math.max(data.length, 1)
        // As many period labels as fit without running into each other.
        const every = Math.max(1, Math.ceil(data.length / Math.floor(plotWidth / 14)))
        data.forEach((row, index) => {
            if (index % every) return
            write(formatPeriod(row[chart.xKey]), left + slot * (index + 0.5), top + height + 4, { size: 6.5, color: SOFT, align: 'center' })
        })
        if (chart.type === 'line') {
            series.forEach((entry, seriesIndex) => {
                doc.setDrawColor(...colorOf(seriesIndex))
                doc.setLineWidth(0.5)
                const points = data.map((row, index) => [left + slot * (index + 0.5), yOf(Number(row[entry.key]) || 0)])
                points.slice(1).forEach(([x, at], index) => doc.line(points[index][0], points[index][1], x, at))
                if (points.length === 1) { doc.setFillColor(...colorOf(seriesIndex)); doc.circle(points[0][0], points[0][1], 0.8, 'F') }
            })
        } else {
            const group = slot * 0.8
            const bar = group / Math.max(series.length, 1)
            data.forEach((row, index) => {
                series.forEach((entry, seriesIndex) => {
                    const value = Number(row[entry.key]) || 0
                    if (!value) return
                    const x = left + slot * index + (slot - group) / 2 + bar * seriesIndex
                    const from = yOf(Math.max(value, 0))
                    doc.setFillColor(...colorOf(seriesIndex))
                    doc.rect(x, from, Math.max(bar - 0.2, 0.2), Math.abs(yOf(value) - yOf(0)), 'F')
                })
            })
        }
        y = top + height + 8
        // Totals under the chart, so the printed figures can be checked
        // against the reports without reading values off the axis.
        if (chart.xKey === 'period' && data.length > 1) {
            const totals = series.map((entry) => `${entry.label}: ${formatValue(data.reduce((sum, row) => sum + (Number(row[entry.key]) || 0), 0), chart.format || 'money')}`)
            paragraph(`Totals for the period. ${totals.join('   ')}`, { size: 7.5 })
        }
    }
    // Names down the side, one bar each, with the figure printed at its end.
    const barList = (chart) => {
        const data = chart.data || []
        const series = chart.series || []
        if (series.length > 1) room(10)
        if (series.length > 1) y = legend(series, y + 3) + 1
        const values = data.flatMap((row) => series.map((entry) => Number(row[entry.key]) || 0))
        const low = Math.min(0, ...values)
        const high = Math.max(0, ...values)
        const nameWidth = 58
        const valueRoom = 26
        const left = MARGIN + nameWidth + 2
        const span = wide - nameWidth - 2 - valueRoom
        const zero = left + (high === low ? 0 : (-low / (high - low)) * span)
        const scale = high === low ? 0 : span / (high - low)
        const barHeight = series.length > 1 ? 2.6 : 3.4
        const rowHeight = Math.max(5.2, series.length * (barHeight + 0.8) + 1.6)
        data.forEach((row) => {
            room(rowHeight)
            write(formatPeriod(row[chart.xKey]), MARGIN, y + rowHeight / 2 + 1, { size: 7.5, color: INK, width: nameWidth, most: 1 })
            series.forEach((entry, seriesIndex) => {
                const value = Number(row[entry.key]) || 0
                const top = y + 0.8 + seriesIndex * (barHeight + 0.8)
                const length = Math.abs(value) * scale
                const x = value < 0 ? zero - length : zero
                doc.setFillColor(...colorOf(seriesIndex))
                if (length > 0) doc.rect(x, top, Math.max(length, 0.3), barHeight, 'F')
                write(formatValue(value, chart.format || 'money'), value < 0 ? x - 1 : x + length + 1, top + barHeight - 0.4, { size: 6.5, color: INK, align: value < 0 ? 'right' : 'left' })
            })
            y += rowHeight
        })
        doc.setDrawColor(...SOFT)
        doc.setLineWidth(0.15)
        y += 3
    }
    const drawChart = (chart, { title = true } = {}) => {
        if (!chart) return
        if (title) subheading(chart.title || chart.key, 40)
        if (!(chart.data || []).length) { paragraph('Nothing to show for this period.'); return }
        if (chart.type === 'horizontalBar') barList(chart)
        else columnChart(chart)
    }

    // A row of tiles: label, figure, and what the tile says under it.
    const drawTiles = (list, comparedWith) => {
        const across = 4
        const box = (wide - 4 * (across - 1)) / across
        for (let start = 0; start < list.length; start += across) {
            const row = list.slice(start, start + across)
            const notes = row.map((kpi) => {
                const hint = kpi.hint || (kpi.change === null || kpi.change === undefined ? '' : `${changeText(kpi.change)} on the ${comparedWith?.days || ''} days before`)
                doc.setFont('helvetica', 'normal').setFontSize(6.8)
                return hint ? doc.splitTextToSize(printable(hint), box - 6).slice(0, 4) : []
            })
            const height = 15 + Math.max(0, ...notes.map((lines) => lines.length)) * 2.9
            room(height + 2)
            const top = y
            row.forEach((kpi, index) => {
                const x = MARGIN + index * (box + 4)
                doc.setFillColor(...TINT)
                doc.roundedRect(x, top, box, height, 1.5, 1.5, 'F')
                write(kpi.label, x + 3, top + 4.6, { size: 7.3, color: SOFT, width: box - 6, most: 1 })
                write(formatKpi(kpi.value, kpi.format), x + 3, top + 10.6, { size: 11, bold: true, color: INK, width: box - 6, most: 1 })
                if (notes[index].length) drawLines(notes[index], x + 3, top + 14.6, { size: 6.8, color: SOFT, step: 2.9 })
            })
            y += height + 4
        }
    }

    // ----- Sections -----
    const drawFrequent = () => {
        if (!frequent.length) return
        heading('Your most opened reports')
        table(['Report', 'Opened', 'Last opened'], frequent.map((report) => [report.title, `${report.count} ${report.count === 1 ? 'time' : 'times'}`, report.lastAt ? new Date(report.lastAt).toLocaleDateString('en-GB') : '']))
    }
    const drawProfit = () => {
        const { financial } = dashboard
        if (!financial) return
        heading('Profit for the period', 50)
        const cards = FINANCIAL.filter((card) => (financial.hasCostOfSales || !card.cogs) && (!card.when || financial[card.when]))
        const figures = cards.map((card) => [card.label, money(financial[card.key])])
        // Five fit on one row. More than that go four to a row, so none sits alone.
        y = drawFigures(doc, figures, y, { margin: MARGIN, across: figures.length <= 5 ? figures.length : 4, strong: true })
        const margins = [financial.hasCostOfSales ? `Gross margin ${percent(financial.grossMargin)}` : '', `Net margin ${percent(financial.netMargin)}`].filter(Boolean)
        paragraph(`${margins.join('. ')}.${financial.adjustmentClasses?.length ? ` Inventory adjustments: ${financial.adjustmentClasses.map((entry) => `${entry.label} ${money(entry.amount)}`).join('; ')}.` : ''}`, { size: 8 })
        if ((financial.steps || []).length) {
            subheading('How net profit was reached', 30)
            const body = []
            const strongRows = new Set()
            financial.steps.forEach((step) => {
                const amount = signedOf(step)
                if (step.kind === 'subtotal' || step.kind === 'total') strongRows.add(body.length)
                body.push([
                    `${step.kind === 'less' ? 'Less: ' : (step.kind === 'income' ? '' : 'Gives: ')}${step.label}`,
                    '',
                    step.kind === 'less' ? (amount < 0 ? `+${money(-amount)}` : `(${money(amount)})`) : money(amount),
                ])
                if ((step.parts || []).length > 1) step.parts.forEach((part) => body.push(['', part.label, money(signedOf(part))]))
            })
            table(['Step', 'Made up of', 'Amount'], body, { numeric: [false, false, true], strong: (index) => strongRows.has(index), columnStyles: { 2: { cellWidth: 34 } } })
            paragraph('From the general ledger. Each step is the total of its accounts in the Account section report.', { size: 7.5 })
        }
    }
    const drawKpiTiles = () => {
        if (!tiles.length) return
        heading('Key figures', 34)
        drawTiles(tiles, dashboard.comparedWith)
    }
    const drawMainChart = () => {
        if (!charts.length) return
        heading(charts[0].title || 'Trend', 80)
        drawChart(charts[0], { title: false })
    }
    const drawMonthly = () => {
        if (!dashboard.monthly) return
        const shown = monthly || (Array.isArray(dashboard.monthly.rows) ? { year: dashboard.monthly.year, rows: dashboard.monthly.rows } : null)
        heading(`Monthly performance${shown ? `, ${shown.year}` : ''}`, 80)
        if (!shown) { paragraph('The monthly figures had not loaded when this was printed. Print again once they show on the dashboard.'); return }
        const rows = shown.rows || []
        if (!rows.length) { paragraph(`Nothing was posted in ${shown.year}.`); return }
        const columns = MONTHLY_COLUMNS.filter((column) => !column.optional || rows.some((row) => row[column.key]))
        const withAdjustments = columns.some((column) => column.key === 'adjustments')
        drawChart({
            key: 'monthly',
            type: 'bar',
            xKey: 'period',
            format: 'money',
            series: [{ key: 'revenue', label: 'Revenue' }, { key: 'cogs', label: 'Cost of goods sold' }, ...(withAdjustments ? [{ key: 'adjustments', label: 'Inventory adjustments' }] : []), { key: 'expenses', label: 'Expenses' }, { key: 'netProfit', label: 'Net profit' }],
            data: rows.map((row) => ({ ...row, period: row.month })),
        }, { title: false })
        const totals = columns.map((column) => money(rows.reduce((sum, row) => sum + (row[column.key] || 0), 0)))
        table(
            ['Month', ...columns.map((column) => column.label)],
            rows.map((row) => [`${MONTH_NAMES[Number(row.month.slice(5, 7)) - 1]} ${row.month.slice(0, 4)}`, ...columns.map((column) => money(row[column.key]))]),
            { numeric: [false, ...columns.map(() => true)], foot: [[`Total for ${shown.year}`, ...totals]], fontSize: 7.2 },
        )
    }
    const drawExpenses = () => {
        const expenses = dashboard.breakdowns?.expenses
        if (!expenses) return
        heading('Where the money goes: expenses', 60)
        paragraph(`Total expenses ${money(expenses.total)}${expenses.ofRevenue !== null && expenses.ofRevenue !== undefined ? `, ${percent(expenses.ofRevenue)} of revenue` : ''}. Grouped the way the chart of accounts groups them. Each group and account is in the Account section report for this period.`)
        if (!(expenses.groups || []).length) { paragraph('No expenses were posted in this period.'); return }
        drawChart(expenses.chart, { title: false })
        const compare = expenses.groups.some((group) => group.before !== undefined)
        const days = dashboard.comparedWith?.days
        const extraHead = compare ? [`${days} days before`, 'Change'] : []
        subheading('Expenses by group', 24)
        table(
            ['Group', 'Amount', 'Share', ...extraHead],
            expenses.groups.map((group) => [group.label, money(group.amount), percent(group.share), ...(compare ? [money(group.before), changeText(group.change)] : [])]),
            { numeric: [false, true, true, true, true], foot: [['Total expenses', money(expenses.total), '100%', ...(compare ? ['', ''] : [])]] },
        )
        if ((expenses.accounts || []).length) {
            subheading('Largest expense accounts', 24)
            table(
                ['Account', 'Group', 'Amount', 'Share', ...extraHead],
                expenses.accounts.map((account) => [`${account.name} (${account.no})`, account.group, money(account.amount), percent(account.share), ...(compare ? [money(account.before), changeText(account.change)] : [])]),
                { numeric: [false, false, true, true, true, true] },
            )
        }
    }
    const drawCostOfSales = () => {
        const costOfSales = dashboard.breakdowns?.costOfSales
        if (!costOfSales) return
        heading('Cost of goods sold: how it was worked out', 60)
        paragraph(costOfSales.note)
        subheading('From the item ledger, at cost', 30)
        const lines = costOfSales.lines || []
        table(
            ['Step', 'What', 'Amount'],
            lines.map((line) => [SIGN_TEXT[line.sign] || '', line.note ? `${line.label}\n${line.note}` : line.label, money(line.amount)]),
            { numeric: [false, false, true], strong: (index) => lines[index]?.sign === 'result', columnStyles: { 0: { cellWidth: 16 }, 2: { cellWidth: 34 } } },
        )
        const { ledger } = costOfSales
        if (ledger) {
            subheading('In the general ledger', 24)
            const body = (ledger.accounts || []).map((account) => [`${account.name} (${account.no})`, money(account.amount)])
            if (!body.length) body.push(['Nothing was posted to these accounts in the period.', ''])
            table(['Account', 'Amount'], body, {
                numeric: [false, true],
                foot: [['Cost of goods sold in the income statement', money(ledger.cogs)], ['Difference from the item ledger', money(ledger.difference)]],
                columnStyles: { 1: { cellWidth: 34 } },
            })
            paragraph(ledger.explanation)
        }
        if ((costOfSales.items || []).length) {
            subheading('Items that cost the most to sell', 40)
            drawChart(costOfSales.chart, { title: false })
            table(
                ['Item', 'Cost of items sold', 'Sales', 'Margin'],
                costOfSales.items.map((item) => [`${item.label} (${item.itemNo})`, money(item.cost), money(item.sales), item.margin === null ? '' : percent(item.margin)]),
                { numeric: [false, true, true, true] },
            )
        }
    }
    const drawPinned = () => {
        const pinned = dashboard.pinned || []
        if (!pinned.length) return
        heading('Your reports')
        pinned.forEach((report) => {
            subheading(report.title, 30)
            paragraph(report.note)
            if ((report.kpis || []).length) drawTiles(report.kpis, null)
            ;(report.charts || []).forEach((chart) => drawChart(chart))
            if (!(report.kpis || []).length && !(report.charts || []).length && !report.note) paragraph('This report has no tiles or chart.')
        })
    }
    const drawOtherCharts = () => {
        if (charts.length < 2) return
        heading('More charts', 50)
        charts.slice(1).forEach((chart) => drawChart(chart))
    }
    const drawLists = () => {
        const lists = dashboard.lists || {}
        heading('At or below reorder point')
        if (!(lists.lowStock || []).length) paragraph('No item is at or below its reorder point. Items without a reorder point on the item card are not checked.')
        else table(['Item', 'On hand', 'Reorder point'], lists.lowStock.map((item) => [`${item.description} (${item.itemNo})`, formatValue(item.onHand, 'qty'), formatValue(item.reorderPoint, 'qty')]), { numeric: [false, true, true] })
        heading('Stock with no sales or consumption in the period')
        if (!(lists.idleStock || []).length) paragraph('Every item in stock moved during this period.')
        else table(['Item', 'On hand', 'Value', 'Last moved out'], lists.idleStock.map((item) => [`${item.description} (${item.itemNo})`, formatValue(item.onHand, 'qty'), money(item.value), item.lastOut || 'Never']), { numeric: [false, true, true, false] })
    }
    const drawInsights = () => {
        const insights = [...(dashboard.insights || [])].sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone))
        heading('Where to focus', 40)
        paragraph(`Read from every part of this dashboard for ${dashboard.params?.from || ''} to ${dashboard.params?.to || ''}: sales, customers, branches, items, margins, cost of goods sold, expenses, stock, cash, receivables and payables. The most pressing come first. The report named under each one shows how it was found.`)
        if (!insights.length) { paragraph('Nothing stands out for this period.'); return }
        insights.forEach((insight) => {
            const tone = TONES[insight.tone] || TONES.watch
            doc.setFont('helvetica', 'bold').setFontSize(9)
            const title = doc.splitTextToSize(printable(insight.title), wide - 10)
            doc.setFont('helvetica', 'normal').setFontSize(8)
            const detail = doc.splitTextToSize(printable(insight.detail || ''), wide - 10)
            const source = insight.link?.report ? `Shown by: ${reportName(insight.link)}` : ''
            const height = 7 + title.length * 3.9 + detail.length * 3.5 + (source ? 4 : 0) + 2
            room(height + 3)
            doc.setFillColor(...WHITE)
            doc.setDrawColor(...LINE)
            doc.setLineWidth(0.2)
            doc.roundedRect(MARGIN, y, wide, height, 1.5, 1.5, 'FD')
            doc.setFillColor(...tone.color)
            doc.rect(MARGIN, y, 1.6, height, 'F')
            write(`${tone.label}   |   ${insight.area || ''}`, MARGIN + 5, y + 4.6, { size: 7.3, bold: true, color: tone.color })
            let at = y + 9
            drawLines(title, MARGIN + 5, at, { size: 9, bold: true, step: 3.9 })
            at += title.length * 3.9
            if (detail.length) { drawLines(detail, MARGIN + 5, at, { size: 8, step: 3.5 }); at += detail.length * 3.5 }
            if (source) write(source, MARGIN + 5, at + 0.6, { size: 7, color: SOFT })
            y += height + 3
        })
    }
    const drawNotes = () => {
        const notes = dashboard.notes || []
        const missing = dashboard.missing || []
        notes.forEach((note) => paragraph(note, { size: 8, color: INK }))
        if (missing.length) {
            heading('Pages not yet published from Business Central', 24)
            table(['Page', 'Table', 'Publish as', 'Needed for'], missing.map((entry) => [entry.page || '', entry.label || '', entry.service || '', entry.optional ? `Optional. ${entry.purpose || ''}` : (entry.reports || []).join(', ')]))
        }
    }

    // ----- The page -----
    const period = dashboard.params ? `${dashboard.params.from} to ${dashboard.params.to}` : filters.period
    y = drawHeading(doc, { company, logo, title: 'Business Central dashboard', lines: [period, printedOn()], margin: MARGIN })
    y = drawFacts(doc, [
        ['Period', filters.period || period],
        ['Compared with', filters.compared || 'No comparison'],
        ['Locations', (filters.locations || []).length ? filters.locations.join(', ') : 'All locations'],
        ...(filters.branches === null || filters.branches === undefined ? [] : [['Branches', filters.branches.length ? filters.branches.join(', ') : 'All branches']]),
        ['Data', filters.source],
    ], y, { margin: MARGIN }) + 2
    drawNotes()
    const DRAW = {
        'section:frequent': drawFrequent,
        'section:profit': drawProfit,
        'section:tiles': drawKpiTiles,
        'section:mainChart': drawMainChart,
        'section:monthly': drawMonthly,
        'section:expenses': drawExpenses,
        'section:costOfSales': drawCostOfSales,
        'section:pinned': drawPinned,
        'section:charts': drawOtherCharts,
        'section:lists': drawLists,
    }
    sections.forEach((id) => { if (DRAW[id]) DRAW[id]() })
    drawInsights()
    numberPages(doc, `Business Central dashboard, ${period}`, { margin: MARGIN })
    return doc
}

/** Makes the dashboard PDF and downloads it. */
export const downloadDashboardPdf = async (options) => {
    const logo = await loadPdfImage(options.company?.logoUrl)
    const doc = buildDashboardPdf(options, logo)
    const params = options.dashboard?.params || {}
    doc.save(`${fileName(`Business Central dashboard ${params.from || ''} to ${params.to || ''}`)}.pdf`)
    return doc
}
