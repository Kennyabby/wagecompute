import { useState } from 'react'
import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Empty, Field, LoadFailed, Loading, Paged, Stat } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { generateExcel, generatePDF } from '../../utils/exportUtils'
import { REPORTS, money, nameOf, reportColumns, reportRows, round2, today } from './partnerFields'

const yearStart = () => `${new Date().getFullYear()}-01-01`

const BUCKETS = [['current', 'Up to 30 days'], ['days31to60', '31 to 60 days'], ['days61to90', '61 to 90 days'], ['over90', 'Over 90 days']]

/**
 * The aging, ledger and balance reports. They are worked out by the server
 * from every invoice, bill, purchase and payment, so they agree with what
 * each partner's page shows.
 */
// side: 'customer' keeps to the customer reports, for the Sales page.
const PartnerReports = ({ ask, customers, vendors = [], companyInfo, onOpenRef, side = '', title = 'Reports' }) => {
    const offered = side ? REPORTS.filter((entry) => entry.side === side) : REPORTS
    const [which, setWhich] = useState(offered[0].key)
    const [fromDate, setFromDate] = useState(yearStart())
    const [toDate, setToDate] = useState(today())
    const [partnerId, setPartnerId] = useState('')
    const [answer, setAnswer] = useState(null)
    const [loading, setLoading] = useState(false)
    const [failed, setFailed] = useState('')
    const report = offered.find((entry) => entry.key === which) || offered[0]
    const partners = report.side === 'customer' ? customers : vendors
    const number = report.side === 'customer' ? 'customerNo' : 'vendorNo'
    const wrongDates = !!fromDate && !!toDate && fromDate > toDate

    const run = async () => {
        if (wrongDates) return
        setLoading(true)
        setFailed('')
        const resp = await ask(`business-partners/${report.route}`, { ...report.body, fromDate, toDate, asOfDate: toDate, partnerId })
        setLoading(false)
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The report could not be made. Check the connection and try again.'); return }
        setAnswer({ key: which, partnerId, fromDate, toDate, ...resp })
    }
    const shown = answer && answer.key === which ? answer : null
    const rows = shown ? reportRows(report, shown) : []
    const columns = reportColumns(report)
    const partnerShown = shown?.partnerId ? nameOf(partners.find((entry) => entry._id === shown.partnerId)?.name, partners.find((entry) => entry._id === shown.partnerId)?.[number]) : `All ${report.side}s`

    const save = async (kind) => {
        const sum = (key) => round2(rows.reduce((all, row) => all + (Number(row[key]) || 0), 0))
        // A ledger's running balance already ends on its total, so only the
        // aging and balance reports get a totals line.
        const data = report.aging ? [...rows, { partner: 'Total', amount: sum('amount'), balance: sum('balance') }]
            : report.balances ? [...rows, { partner: 'Total', debit: sum('debit'), credit: sum('credit'), balance: sum('balance') }]
                : rows
        const sheet = columns.map((column) => ({
            name: column.label,
            reference: column.key,
            numeric: !!column.number,
            ...(column.money ? { pdfText: (value) => (value === '' || value === undefined || value === null ? '' : money(value)) } : {}),
        }))
        const range = { startDate: report.aging ? '' : shown.fromDate, endDate: shown.toDate }
        const filters = { [report.side === 'customer' ? 'Customer' : 'Vendor']: partnerShown, ...(report.aging ? { 'As at': shown.toDate } : {}) }
        if (kind === 'pdf') await generatePDF(data, sheet, companyInfo, report.aging ? `As at ${shown.toDate}` : range, report.label, filters, { totalsRow: report.aging || report.balances })
        else await generateExcel(data, sheet, companyInfo, report.aging ? `As at ${shown.toDate}` : range, report.label, filters, false, { skipAutoTotals: true })
    }

    return (
        <Card
            className='bpx-report'
            title={title}
            description={report.note}
            actions={shown && rows.length ? (
                <>
                    <Button small onClick={() => save('excel')}><IoDownloadOutline /> Excel</Button>
                    <Button small onClick={() => save('pdf')}><IoDownloadOutline /> PDF</Button>
                </>
            ) : null}
        >
            <form className='bpx-report-form' onSubmit={(event) => { event.preventDefault(); run() }}>
                <Field label='Report'>
                    <select value={which} onChange={(event) => { setWhich(event.target.value); setPartnerId('') }}>
                        {offered.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
                    </select>
                </Field>
                <Field label={report.side === 'customer' ? 'Customer' : 'Vendor'}>
                    <select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
                        <option value=''>All {report.side}s</option>
                        {partners.map((entry) => <option key={entry._id} value={entry._id}>{nameOf(entry.name, entry[number])}</option>)}
                    </select>
                </Field>
                <Field label='From' hint={report.aging ? 'Documents dated before this are left out.' : undefined}>
                    <input type='date' value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} />
                </Field>
                <Field label={report.aging ? 'As at' : 'To'} hint={wrongDates ? 'It cannot be before the From date.' : undefined}>
                    <input type='date' value={toDate} onChange={(event) => setToDate(event.target.value)} />
                </Field>
                <div className='bpx-report-go'><Button variant='primary' type='submit' disabled={loading || wrongDates}>{loading ? 'Working it out...' : 'Show report'}</Button></div>
            </form>

            {failed ? <LoadFailed onRetry={run}>{failed}</LoadFailed>
                : loading ? <Loading label='Working out the report' rows={4} />
                    : !shown ? <Empty title='Choose a report and press Show report'>{report.note}</Empty>
                        : (
                            <>
                                {report.aging ? (
                                    <div className='ux-stats bpx-stats'>
                                        {BUCKETS.map(([key, label]) => <Stat key={key} label={label} value={money(shown.totals?.[key])} tone={key === 'over90' && shown.totals?.[key] > 0 ? 'warn' : ''} />)}
                                        <Stat label='All together' value={money(shown.totals?.total)} />
                                    </div>
                                ) : null}
                                <p className='ux-note bpx-note'>{partnerShown}, {report.aging ? `as at ${showDate(shown.toDate)}` : `${showDate(shown.fromDate)} to ${showDate(shown.toDate)}`}.</p>
                                {!rows.length ? <Empty title={report.aging ? 'Nothing is owed' : 'Nothing in these dates'}>{report.aging ? 'Every document in the dates is paid.' : 'Try wider dates or another partner.'}</Empty> : (
                                    <Paged rows={rows} label='lines' keepAs={`report-${which}`} resetKey={`${which}|${shown.fromDate}|${shown.toDate}|${shown.partnerId}`}>{(page) => (
                                        <table className='ux-table'>
                                            <thead><tr>{columns.map((column) => <th key={column.key} className={column.number ? 'is-number' : undefined}>{column.label}</th>)}</tr></thead>
                                            <tbody>
                                                {page.map((row) => (
                                                    <tr key={row.key}>
                                                        {columns.map((column) => {
                                                            const value = row[column.key]
                                                            const shownValue = column.date ? showDate(value) || '-' : column.money ? money(value) : value ?? '-'
                                                            const opens = column.key === 'documentNo' && onOpenRef && value
                                                            return (
                                                                <td key={column.key} data-label={column.label} className={column.number ? 'is-number' : column.date ? 'ux-date' : undefined}>
                                                                    {opens ? <button type='button' className='ux-row-button' onClick={() => onOpenRef(null, String(value))} title='Open it'>{shownValue}</button> : shownValue}
                                                                </td>
                                                            )
                                                        })}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}</Paged>
                                )}
                            </>
                        )}
        </Card>
    )
}

export default PartnerReports
