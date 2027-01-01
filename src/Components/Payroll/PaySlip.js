import { useState } from 'react'
import Barcode from 'react-barcode'
import { Button, Dialog, Field, Notice, SlideOver } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { useStaffDebt } from '../Shared/staffDebt'
import { deductionsOf, exact, fieldsOf, inAccounts, inWords, money, monthText, slipNumber } from './payrollFields'
import { savePaySlips } from './payrollPdf'

const Notes = ({ notes, onSave, onClose }) => {
    const [text, setText] = useState(notes.join('\n'))
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const save = async () => {
        if (busy) return
        setBusy(true)
        const failed = await onSave(text.split('\n').map((line) => line.trim()).filter(Boolean))
        setBusy(false)
        if (failed) setProblem(failed)
        else onClose()
    }
    return (
        <Dialog title='Notes at the foot of every pay slip' onClose={() => { if (!busy) onClose() }} onSubmit={save} footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Saving...' : 'Save notes'}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
            <Field label='Notes' hint='One to a line, up to 12 lines. Leave it empty for none.'>
                <textarea rows={8} maxLength={2600} value={text} onChange={(event) => setText(event.target.value)} />
            </Field>
        </Dialog>
    )
}

/** A pay slip as it prints. */
const PaySlip = ({ line: opened, locked, company, logoUrl, photoOf, notes, mayEditNotes, onNotes, onSave, onExported, onClose }) => {
    const { on: staffDebt } = useStaffDebt()
    const [line, setLine] = useState(opened)
    const toSave = !locked && !inAccounts(line)
    const stuck = toSave && line.listed && line.noSalary
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [editing, setEditing] = useState(false)
    const photo = photoOf(line)
    const address = [company?.address, company?.city, company?.state, company?.country].filter(Boolean).join(', ')
    const print = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        try {
            let final = line
            if (toSave) {
                // Saved first, so the paper says what the accounts say.
                const answer = await onSave({ no: line.no, id: line.id, version: line.version, ...fieldsOf(line) })
                if (answer.problem) { setProblem(answer.problem); return }
                final = answer.line
                setLine(final)
            }
            if (await savePaySlips({ lines: [final], staffDebt, company, logoUrl, notes, photoOf })) onExported(final)
        } catch (error) {
            setProblem('The PDF could not be made. Check the connection and try again.')
        } finally {
            setBusy(false)
        }
    }
    const fact = (label, value) => <div key={label}><dt>{label}</dt><dd>{value || '-'}</dd></div>
    const table = (title, rows, total, sum) => (
        <table>
            <thead><tr><th>{title}</th><th>₦</th></tr></thead>
            <tbody>{rows.map(([label, value]) => <tr key={label}><td>{label}</td><td>{exact(value)}</td></tr>)}</tbody>
            <tfoot><tr><td>{total}</td><td>{exact(sum)}</td></tr></tfoot>
        </table>
    )
    return (
        <>
            <SlideOver
                wide
                className='pay-slip-panel'
                title={`Print pay slip, ${line.name || line.id}`}
                subtitle={monthText(line)}
                onClose={onClose}
                footer={(
                    <>
                        {mayEditNotes ? <Button className='ux-push' onClick={() => setEditing(true)}>Change the notes</Button> : null}
                        <Button onClick={onClose}>Close</Button>
                        <Button variant='primary' disabled={busy || stuck} onClick={print}>{busy ? 'Making the PDF...' : toSave ? 'Save pay and download PDF' : 'Download PDF to print'}</Button>
                    </>
                )}
            >
                {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
                {stuck ? <div className='ux-message'><Notice tone='warn' title='No salary on record'>There is no pay to print. Close this, press Fix pay, and add a salary or mark them as not paid this month.</Notice></div>
                    : toSave ? <div className='ux-message'><Notice tone='warn' title='Not in the accounts yet'>These are the figures as they stand today. They are saved as you print, so the slip and the accounts say the same.</Notice></div>
                        : line.saved ? null : <div className='ux-message'><Notice title='Never saved'>This month is closed in the accounts, so the slip shows the figures as they stand.</Notice></div>}
                <article className='pay-slip'>
                    <header>
                        {logoUrl ? <img className='pay-slip-logo' src={logoUrl} alt='' /> : null}
                        <div>
                            <h3>{company?.name}</h3>
                            {address ? <p>{address}</p> : null}
                            {company?.emailid ? <p>{company.emailid}</p> : null}
                        </div>
                        <div className='pay-slip-title'>
                            <h4>Pay slip</h4>
                            <strong>{monthText(line)}</strong>
                            <p>No. {slipNumber(line)}</p>
                        </div>
                    </header>
                    <div className='pay-slip-who'>
                        {photo ? <img src={photo} alt='' /> : null}
                        <div>
                            <strong>{line.name || line.id}</strong>
                            <p>{[line.position, line.department].filter(Boolean).join(', ')}</p>
                            <div className='pay-slip-facts'>
                                <dl>{fact('Employee ID', line.id)}{fact('Engaged', showDate(line.hiredDate))}{fact('Date of birth', showDate(line.dateOfBirth))}{fact('Sex', line.gender)}{fact('Phone', line.phoneNo)}</dl>
                                <dl>{fact('Payment date', `${line.monthDays} ${monthText(line)}`)}{fact('Bank', line.bankName)}{fact('Branch', line.bankBranch)}{fact('Account', line.accountNo)}{fact('Address', line.address)}</dl>
                            </div>
                        </div>
                    </div>
                    <div className='pay-slip-days'>
                        {[['Expected days', line.expected], ['Days worked', line.days], ['Absent days', line.absent], ['Monthly salary', money(line.salary)]].map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
                    </div>
                    <div className='pay-slip-sides'>
                        {table('Earnings', [['Pay for the days worked', line.pay], ['Salary adjustment', line.adjustment], ['Bonus', line.bonus]], 'Gross pay', line.gross)}
                        {table('Deductions', deductionsOf(line, staffDebt), 'Total deductions', line.deductions)}
                    </div>
                    <div className='pay-slip-net'><div><span>Net pay</span><p>{inWords(line.net)}</p></div><b>₦{exact(line.net)}</b></div>
                    {line.net < 0 ? <p className='ux-note'>More is owed than was earned. The balance goes to next month{staffDebt ? ' as previous debt' : ''}.</p> : null}
                    <div className='pay-slip-sign'><span>Account officer / cashier</span><span>Managing director</span></div>
                    {notes.length ? <div className='pay-slip-notes'><b>Please note</b>{notes.map((note, index) => <p key={`${index}${note}`}>{note}</p>)}</div> : null}
                    <div className='pay-slip-code'><Barcode value={slipNumber(line)} width={1} height={32} margin={0} displayValue={false} background='transparent' /><p>{slipNumber(line)}</p></div>
                </article>
            </SlideOver>
            {editing ? <Notes notes={notes} onSave={onNotes} onClose={() => setEditing(false)} /> : null}
        </>
    )
}

export default PaySlip
