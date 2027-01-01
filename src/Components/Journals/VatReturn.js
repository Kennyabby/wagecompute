import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { generateExcel, generatePDF } from '../../utils/exportUtils'
import { twoDp } from '../../Resources/twoDp'
import { showDate } from '../Employees/employeeFields'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SectionHead, Stat, TableRoom, Tag } from '../Shared/ui/kit'

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100
const money = (value) => `${value < 0 ? '-' : ''}₦${Math.abs(round2(value)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }
export const monthName = (month) => new Date(`${month}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
const KIND = { sale: 'Sale', purchase: 'Purchase', hand: 'Journal' }

/** The lines of the return, in the order the tax office's form asks for them. */
export const returnLines = (totals) => [
    ...totals.standard.map((line) => ({ label: `Sales at ${line.rate}%`, net: line.net, tax: line.tax })),
    { label: 'Zero rated sales', net: totals.zero, tax: 0 },
    { label: 'Exempt sales', net: totals.exempt, tax: 0 },
    { label: 'VAT on sales', tax: totals.outputTax, strong: true },
    { label: 'Purchases carrying VAT', net: totals.inputNet, tax: totals.inputTax },
    { label: 'VAT on purchases claimed back', tax: -totals.claimed, strong: true },
    ...(totals.notClaimed ? [{ label: 'VAT on purchases not claimed, kept in the cost', tax: totals.notClaimed, aside: true }] : []),
    ...(totals.withheldByCustomers ? [{ label: 'VAT customers kept back and paid for you', tax: -totals.withheldByCustomers, strong: true }] : []),
    ...(['output', 'input', 'withheld'].some((key) => totals.byHand[key]) ? [{ label: 'Typed straight onto the VAT accounts in Journals', tax: round2(totals.byHand.output - totals.byHand.input - totals.byHand.withheld), strong: true }] : []),
]

const PayDialog = ({ report, kind, busy, problem, methods, minDate, onPay, onClose }) => {
    const owed = kind === 'return' ? Math.min(round2(report.totals.due - report.paid.return), report.owed) : round2(report.totals.withheldDue - report.paid.withheld)
    const [form, setForm] = useState({ amount: String(owed), payPoint: methods.length === 1 ? methods[0].name : '', postingDate: today(), reference: '' })
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const amount = round2(form.amount)
    const wrong = !(amount > 0) ? 'Enter the amount.' : amount > owed + 0.005 ? `Only ${money(owed)} is still to be paid.` : !form.payPoint ? 'Choose the payment method.' : form.postingDate > today() || (minDate && form.postingDate < minDate) ? 'Choose another date.' : ''
    return (
        <Dialog title={kind === 'return' ? `Pay VAT for ${monthName(report.month)}` : `Pay VAT kept back from vendors, ${monthName(report.month)}`} onClose={() => { if (!busy) onClose() }} onSubmit={() => { if (!wrong && !busy) onPay({ ...form, amount, kind }) }} footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !!wrong}>{busy ? 'Recording...' : `Record ${money(amount)}`}</Button></>}>
            {problem ? <Notice tone='warn' title='Not recorded'>{problem}</Notice> : null}
            <p>Record what was paid to the tax office. {money(owed)} is still to be paid.</p>
            <Field label='Amount'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.amount)} disabled={busy} onChange={set('amount')} /></Field>
            <Field label='Paid from'><select value={form.payPoint} disabled={busy} onChange={set('payPoint')}><option value=''>Choose a payment method</option>{methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}</select></Field>
            <Field label='Date paid'><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={set('postingDate')} /></Field>
            <Field label='Reference' hint='The tax office receipt or transfer number.'><input value={form.reference} maxLength={80} disabled={busy} onChange={set('reference')} /></Field>
            {wrong && form.amount ? <p className='ux-note' role='alert'>{wrong}</p> : null}
        </Dialog>
    )
}

/**
 * VAT charged, claimed and owed for a month, filing it, and recording its
 * payment (wageserver Vat/vat.js). The figures are added up from the ledger
 * on the server each time the month opens, until it is filed. A filed month
 * keeps the figures it was sent with.
 */
const VatReturn = ({ minDate = '', onSetUp, onPost }) => {
    const { fetchServer, server, company, companyRecord, centralCompany, paymentMethods } = useContext(ContextProvider)
    const [month, setMonth] = useState('')
    const [report, setReport] = useState(null)
    const [failed, setFailed] = useState('')
    const [loading, setLoading] = useState(false)
    const [asking, setAsking] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [note, setNote] = useState('')
    const [filing, setFiling] = useState({ reference: '', notes: '' })
    const key = useRef('')
    const turn = useRef(0)
    const ask = (path, body = {}) => Promise.resolve(fetchServer('POST', body, `vat/${path}`, server)).catch(() => null)
    const load = async (wanted = month) => {
        const mine = ++turn.current
        setLoading(true)
        setFailed('')
        const resp = await ask('report', wanted ? { month: wanted } : {})
        if (mine !== turn.current) return
        setLoading(false)
        if (!resp?.ok) { setFailed(resp?.mess || 'The VAT figures could not be loaded. Check the connection and try again.'); return }
        setReport(resp)
        if (resp.month) setMonth(resp.month)
    }
    useEffect(() => { load('') }, [company]) // eslint-disable-line react-hooks/exhaustive-deps

    const open = (what) => { setProblem(''); setNote(''); key.current = `vat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; setAsking(what) }
    const act = async (path, body) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (!resp?.ok) {
            setProblem(resp?.mess || 'It did not go through. Check the connection and try again.')
            if (resp?.code === 'VAT_CHANGED') load()
            return
        }
        setAsking('')
        setNote(resp.mess)
        load()
        if (onPost) onPost()
    }

    if (failed && !report) return <Card><LoadFailed onRetry={() => load()}>{failed}</LoadFailed></Card>
    if (!report) return <Card><Loading label='Working out the VAT' rows={5} /></Card>
    if (report.off) return <Card><Empty title='VAT is not set up'>Once an admin turns it on, the VAT on every sale and purchase is added up here each month, ready to file. {onSetUp ? <Button small onClick={onSetUp}>Set up VAT</Button> : 'Ask a workspace admin to open Settings, VAT.'}</Empty></Card>

    const { totals, rows } = report
    const filed = report.status === 'filed'
    const leftReturn = filed ? Math.max(0, Math.min(round2(totals.due - report.paid.return), report.owed)) : 0
    const leftWithheld = Math.max(0, round2(totals.withheldDue - report.paid.withheld))
    const methods = (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.some((name) => ['expense', 'purchase'].includes(name)))
    const late = (day) => day < today()
    const mayFileNow = report.mayFile && !filed && report.ended && report.nextToFile === report.month
    const why = filed ? '' : !report.ended ? `It can be filed once ${monthName(report.month)} has ended.` : report.nextToFile !== report.month ? `File ${monthName(report.nextToFile)} first. Returns are filed in order.` : !report.mayFile ? 'Filing needs File monthly VAT returns in Team Access.' : ''
    const months = (() => {
        const list = []
        const at = new Date()
        for (let i = 0; i < 36; i += 1) {
            const one = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`
            if (one < report.settings.startsOn.slice(0, 7)) break
            list.push(one)
            at.setDate(1); at.setMonth(at.getMonth() - 1)
        }
        if (!list.includes(report.month)) list.push(report.month)
        return list
    })()
    const stateOf = (one) => report.returns.find((entry) => entry.month === one && entry.status === 'filed')

    const sheet = [
        { name: 'Date', reference: 'day' }, { name: 'Kind', reference: 'kind' }, { name: 'What', reference: 'what' }, { name: 'Reference', reference: 'reference' }, { name: 'Customer or vendor', reference: 'partner' }, { name: 'Tax ID', reference: 'taxId' },
        ...[['Before VAT', 'net'], ['VAT', 'tax'], ['Claimed back', 'claimed'], ['Kept back', 'withheld']].map(([name, reference]) => ({ name, reference, numeric: true, pdfText: (value) => (value ? round2(value).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '') })),
    ]
    const sheetRows = [
        ...returnLines(totals).map((line) => ({ day: '', kind: 'Summary', what: line.label, reference: '', partner: '', taxId: '', net: line.net || 0, tax: line.tax, claimed: 0, withheld: 0 })),
        { day: '', kind: 'Summary', what: totals.due >= 0 ? 'To pay' : 'Credit carried to the next return', reference: '', partner: '', taxId: '', net: 0, tax: totals.due, claimed: 0, withheld: 0 },
        ...rows.map((row) => ({ ...row, day: String(row.day).slice(0, 10), kind: KIND[row.kind] || row.kind, what: row.count > 1 ? `${row.what}, ${row.count} records` : row.what })),
    ]
    const info = { name: centralCompany?.name || companyRecord?.name || company, address: centralCompany?.address || '', phone: centralCompany?.phone || '', email: centralCompany?.email || '', logoUrl: centralCompany?.logoUrl || null }
    const exportAs = async (how) => {
        setNote('')
        const args = [sheetRows, sheet, info, monthName(report.month), 'VAT return', { 'Tax ID': report.settings.taxId, State: filed ? `Filed ${new Date(report.filedAt).toLocaleDateString()}` : 'Not filed yet' }]
        try { await (how === 'pdf' ? generatePDF : generateExcel)(...args) } catch (error) { setNote(error?.message || 'The file could not be made. Try again.') }
    }

    return (
        <>
            <SectionHead
                title={`VAT for ${monthName(report.month)}`}
                description='Added up from the ledger. Sales show the VAT you charged, purchases the VAT you claim back.'
                actions={(
                    <>
                        <select className='ux-input' aria-label='Month' value={report.month} disabled={loading || busy} onChange={(event) => { setNote(''); setMonth(event.target.value); load(event.target.value) }}>
                            {months.map((one) => <option key={one} value={one}>{monthName(one)}{stateOf(one) ? ', filed' : ''}</option>)}
                        </select>
                        <Button disabled={loading} onClick={() => exportAs('excel')}>Excel</Button>
                        <Button disabled={loading} onClick={() => exportAs('pdf')}>PDF</Button>
                        {mayFileNow ? <Button variant='primary' disabled={loading} onClick={() => open('file')}>File this month</Button> : null}
                    </>
                )}
            />
            {failed ? <div className='ux-message'><Notice tone='warn' title='Not up to date' action={<Button small onClick={() => load()}>Try again</Button>}>{failed}</Notice></div> : null}
            {note ? <div className='ux-message'><Notice tone='good' title='Done'><span role='status'>{note}</span></Notice></div> : null}
            {!report.settings.enabled ? <div className='ux-message'><Notice title='VAT is switched off'>New records carry none. Months not filed yet still have to be filed.</Notice></div> : null}
            <div className='ux-stats is-headline'>
                <Stat label='VAT on sales' value={money(totals.outputTax)} loading={loading} />
                <Stat label='Claimed back' value={money(totals.claimed)} loading={loading} />
                <Stat label={totals.due < 0 ? 'Credit to carry forward' : 'To pay'} value={money(Math.abs(totals.due))} loading={loading} tone={!filed && report.ended && late(report.returnDue) ? 'bad' : ''} note={filed ? `Filed ${new Date(report.filedAt).toLocaleDateString()} by ${report.filedBy}` : `File and pay by ${showDate(report.returnDue)}${report.ended && late(report.returnDue) ? ', which has passed' : ''}`} />
                {totals.withheldDue ? <Stat label='Kept back from vendors' value={money(totals.withheldDue)} loading={loading} tone={leftWithheld && late(report.withheldDue) ? 'bad' : ''} note={leftWithheld ? `Pay by ${showDate(report.withheldDue)}` : 'Paid'} /> : null}
            </div>
            {why ? <p className='ux-note'>{why} A month with nothing to report still has to be filed.</p> : null}
            {(leftReturn > 0 || leftWithheld > 0) && report.mayFile ? (
                <div className='ux-message'><Notice tone='warn' title={leftReturn > 0 ? `${money(leftReturn)} is filed and not paid yet` : `${money(leftWithheld)} kept back from vendors is not paid over yet`} action={(
                    <>
                        {leftReturn > 0 ? <Button small onClick={() => open('return')}>Record the payment</Button> : null}
                        {leftWithheld > 0 ? <Button small onClick={() => open('withheld')}>Pay over VAT kept back</Button> : null}
                    </>
                )}>Pay the tax office, then record it here so the ledger shows it.</Notice></div>
            ) : null}
            <Card title='The return' className='settings-gap'>
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Line</th><th className='is-number'>Amount before VAT</th><th className='is-number'>VAT</th></tr></thead>
                        <tbody>
                            {returnLines(totals).map((line) => <tr key={line.label}><td data-label='Line'>{line.strong ? <strong>{line.label}</strong> : line.label}</td><td data-label='Before VAT' className='is-number'>{line.net === undefined ? '' : money(line.net)}</td><td data-label='VAT' className='is-number'>{line.strong ? <strong>{money(line.tax)}</strong> : money(line.tax)}</td></tr>)}
                            <tr><td data-label='Line'><strong>{totals.due < 0 ? 'Credit carried to the next return' : 'To pay'}</strong></td><td /><td data-label='VAT' className='is-number'><strong>{money(Math.abs(totals.due))}</strong></td></tr>
                        </tbody>
                    </table>
                </TableRoom>
                {report.payments.length ? <ul className='settings-plain-list'>{report.payments.map((payment) => <li key={payment.key}>{money(payment.amount)} paid {showDate(payment.day)} from {payment.payPoint}{payment.kind === 'withheld' ? ', VAT kept back from vendors' : ''}{payment.reference ? `, ${payment.reference}` : ''}</li>)}</ul> : null}
                {filed && (report.reference || report.notes) ? <p className='ux-note'>{[report.reference, report.notes].filter(Boolean).join('. ')}</p> : null}
            </Card>
            <Card title='Where it came from' description='Till sales are one row a day. Anything with a name on it has its own row.'>
                {!rows.length ? <Empty title='Nothing with VAT this month'>File it all the same once the month has ended. The law asks for a return every month.</Empty> : (
                    <Paged rows={rows} label='records' resetKey={report.month}>{(shown) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Date</th><th>Kind</th><th>What</th><th>Customer or vendor</th><th>Tax ID</th><th className='is-number'>Before VAT</th><th className='is-number'>VAT</th><th className='is-number'>Claimed back</th><th className='is-number'>Kept back</th></tr></thead>
                                <tbody>{shown.map((row, index) => (
                                    <tr key={`${row.day}-${row.reference}-${index}`}>
                                        <td data-label='Date' className='ux-date'>{showDate(String(row.day).slice(0, 10))}</td>
                                        <td data-label='Kind'><Tag tone={row.kind === 'sale' ? 'good' : row.kind === 'hand' ? 'warn' : ''}>{KIND[row.kind] || row.kind}</Tag></td>
                                        <td data-label='What'>{row.what || '-'}{row.reference ? <small className='ux-note'> {row.reference}</small> : row.count > 1 ? <small className='ux-note'> {row.count} records</small> : null}</td>
                                        <td data-label='Customer or vendor'>{row.partner || '-'}</td>
                                        <td data-label='Tax ID'>{row.taxId || '-'}</td>
                                        <td data-label='Before VAT' className='is-number'>{money(row.net)}</td>
                                        <td data-label='VAT' className='is-number'>{money(row.tax)}</td>
                                        <td data-label='Claimed back' className='is-number'>{row.claimed ? money(row.claimed) : '-'}</td>
                                        <td data-label='Kept back' className='is-number'>{row.withheld ? money(row.withheld) : '-'}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
                {report.hidden ? <p className='ux-note'>{report.hidden} more records are in the figures above and not listed.</p> : null}
            </Card>
            {asking === 'file' ? (
                <Dialog title={`File VAT for ${monthName(report.month)}?`} onClose={() => { if (!busy) setAsking('') }} onSubmit={() => { if (!busy) act('file', { month: report.month, due: totals.due, ...filing }) }} footer={<><Button disabled={busy} onClick={() => setAsking('')}>Not yet</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Filing...' : 'File this month'}</Button></>}>
                    {problem ? <Notice tone='warn' title='Not filed'>{problem}</Notice> : null}
                    <p>Send the return on the tax office's own portal first, with the figures here. Filing keeps them as they are and moves the month's VAT to VAT Payable. It cannot be undone. Anything posted into {monthName(report.month)} later joins the next return.</p>
                    <p><strong>{totals.due < 0 ? `${money(-totals.due)} is carried to the next return.` : `${money(totals.due)} to pay by ${showDate(report.returnDue)}.`}</strong></p>
                    <Field label='Reference' hint='The number the tax office gave you, if any.'><input value={filing.reference} maxLength={60} disabled={busy} onChange={(event) => setFiling((was) => ({ ...was, reference: event.target.value }))} /></Field>
                    <Field label='Notes'><input value={filing.notes} maxLength={500} disabled={busy} onChange={(event) => setFiling((was) => ({ ...was, notes: event.target.value }))} /></Field>
                </Dialog>
            ) : null}
            {asking === 'return' || asking === 'withheld' ? <PayDialog report={report} kind={asking} busy={busy} problem={problem} methods={methods} minDate={minDate} onPay={(form) => act('pay', { ...form, month: report.month, key: key.current })} onClose={() => setAsking('')} /> : null}
        </>
    )
}

export default VatReturn
