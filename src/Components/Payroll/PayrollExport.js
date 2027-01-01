import { useState } from 'react'
import { Button, Dialog, Notice } from '../Shared/ui/kit'
import { downloadCsv, downloadList } from '../Shared/lists/listSheets'
import { inAccounts, monthText, peopleText } from './payrollFields'
import { savePaySlips, savePayrollSchedule } from './payrollPdf'
import { useStaffDebt } from '../Shared/staffDebt'

const KINDS = {
    schedule: { label: 'Payroll schedule', note: 'Everyone with their pay, deductions and totals, for signing.', formats: ['pdf', 'xlsx', 'csv'] },
    bank: { label: 'Bank payment list', note: 'Names, banks, account numbers and net pay, for whoever pays. People with nothing to be paid are left out.', formats: ['xlsx', 'csv'] },
    slips: { label: 'Pay slips', note: 'One page for each person, in one PDF.', formats: ['pdf'] },
}
const FORMATS = { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' }

/** The month on paper or in a file. The server sends the rows, so it decides
 *  who may take them and keeps a record of it. */
const PayrollExport = ({ ask, period, shown, everything, company, logoUrl, notes, photoOf, lockOf, onSaveAll, onClose }) => {
    const { on: staffDebt } = useStaffDebt()
    const [what, setWhat] = useState('schedule')
    const [format, setFormat] = useState('pdf')
    const [who, setWho] = useState(shown.length ? 'shown' : 'all')
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    const chosen = who === 'shown' ? shown : everything
    // Money is paid from the bank list and slips are handed out, so both wait
    // for the accounts. The server refuses them as well.
    const ahead = what === 'schedule' ? [] : chosen.filter((line) => !lockOf(line) && !inAccounts(line) && (what === 'slips' || line.net > 0))
    const unsaved = what === 'schedule' ? chosen.filter((line) => !line.saved).length : 0
    const noAccount = chosen.filter((line) => line.net > 0 && !line.accountNo).length
    const pick = (kind) => { setWhat(kind); if (!KINDS[kind].formats.includes(format)) setFormat(KINDS[kind].formats[0]) }

    const run = async () => {
        if (busy) return
        setBusy('Making the file...')
        setProblem('')
        try {
            const resp = await ask('payroll/export', { ...period, what, keys: chosen.map((line) => line.key) })
            if (resp.err || !resp.rows) { setProblem(resp.mess || 'The payroll could not be exported. Please try again.'); return }
            if (!resp.rows.length) { setProblem('There is nobody to pay on this list.'); return }
            const words = { sheet: KINDS[what].label }
            let made = true
            if (what === 'slips') made = await savePaySlips({ lines: resp.rows, staffDebt, company, logoUrl, notes, photoOf, onProgress: (n) => { if (resp.rows.length > 1) setBusy(`Pay slip ${n} of ${resp.rows.length}...`) } })
            else if (format === 'pdf') made = await savePayrollSchedule({ rows: resp.rows, period, company, logoUrl })
            else await (format === 'csv' ? downloadCsv : downloadList)(resp, monthText(period), words)
            if (made !== false) onClose()
        } catch (error) {
            setProblem('The file could not be made. Check the connection and try again.')
        } finally {
            setBusy('')
        }
    }
    const choice = (name, value, held, choose, label, note, disabled = false) => (
        <label key={value} className={`ux-check${disabled ? ' is-disabled' : ''}`}>
            <input type='radio' name={name} value={value} checked={held === value} disabled={disabled || !!busy} onChange={() => choose(value)} />
            <span>{label}{note ? <small>{note}</small> : null}</span>
        </label>
    )
    return (
        <Dialog title={`Export ${monthText(period)}`} onClose={() => { if (!busy) onClose() }} onSubmit={run} footer={<><Button disabled={!!busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={!!busy || !chosen.length || !!ahead.length}>{busy || 'Export'}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
            <fieldset className='ux-choice'><legend>What</legend>{Object.entries(KINDS).map(([key, { label, note }]) => choice('what', key, what, pick, label, note))}</fieldset>
            <fieldset className='ux-choice'><legend>File</legend>{KINDS[what].formats.map((key) => choice('format', key, format, setFormat, FORMATS[key]))}</fieldset>
            <fieldset className='ux-choice'>
                <legend>Who</legend>
                {choice('who', 'shown', who, setWho, 'The people on screen', `${peopleText(shown.length)}, in the same order.`, !shown.length)}
                {choice('who', 'all', who, setWho, 'Everyone in the month', peopleText(everything.length))}
            </fieldset>
            {ahead.length ? <Notice tone='warn' title={`The accounts do not have ${ahead.length === 1 ? 'one of these people' : `${ahead.length} of these people`} yet`} action={<Button small disabled={!!busy} onClick={onSaveAll}>Save their pay first</Button>}>{KINDS[what].label === 'Pay slips' ? 'Pay slips can be handed out' : 'Money can be paid'} once the pay is saved, so that the two agree.</Notice> : null}
            {unsaved ? <Notice tone='warn'>{unsaved === 1 ? 'One of these pay slips is' : `${unsaved} of these pay slips are`} not saved, so the figures can still change.</Notice> : null}
            {what === 'bank' && noAccount ? <div className='pay-more'><Notice tone='warn'>{peopleText(noAccount)} {noAccount === 1 ? 'has' : 'have'} no account number.</Notice></div> : null}
        </Dialog>
    )
}

export default PayrollExport
