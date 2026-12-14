import { useState } from 'react'
import { Button, Dialog, Notice } from '../Shared/ui/kit'
import { downloadEmployees } from './employeeSheets'
import { LIST_COLUMNS, nameOf, showDate } from './employeeFields'

const count = (list) => `${list.length.toLocaleString()} ${list.length === 1 ? 'person' : 'people'}`

/** The list as a file. The server sends the rows, so it decides what the person may take and keeps a record of it. */
const EmployeeExport = ({ ask, shown, people, company, canSeePay, onClose }) => {
    const [who, setWho] = useState(shown.length ? 'shown' : 'all')
    const [format, setFormat] = useState('excel')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')

    const run = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        try {
            const chosen = who === 'shown' ? shown : people
            const resp = await ask('employees/export', { ids: chosen.map((person) => person.i_d), format })
            if (resp.err || !resp.rows) { setProblem(resp.mess || 'The list could not be exported. Please try again.'); return }
            const day = new Date().toLocaleDateString('en-CA')
            if (format === 'excel') await downloadEmployees(resp, day)
            else {
                const dismissed = resp.rows.some((row) => row.dismissalDate)
                const columns = LIST_COLUMNS.filter((column) => dismissed || !column.dismissed).map((column) => ({ name: column.label, reference: column.key }))
                const rows = resp.rows.map((row) => Object.fromEntries(LIST_COLUMNS.map((column) => [column.key, column.key === 'name' ? nameOf(row) : column.date ? showDate(column.text(row)) : String(column.text(row) ?? '')])))
                const { generatePDF } = await import('../../utils/exportUtils')
                const made = await generatePDF(rows, columns, { name: company, address: '', phone: '', email: '' }, null, 'Employees')
                if (made === false) return // the address question was cancelled
            }
            onClose()
        } catch (error) {
            setProblem('The file could not be made. Please try again.')
        } finally {
            setBusy(false)
        }
    }

    const Choice = ({ name, value, chosen, onChoose, label, note, disabled }) => (
        <label className={`ux-check${disabled ? ' is-disabled' : ''}`}>
            <input type='radio' name={name} value={value} checked={chosen === value} disabled={disabled || busy} onChange={() => onChoose(value)} />
            <span>{label}{note ? <small>{note}</small> : null}</span>
        </label>
    )

    return (
        <Dialog
            title='Export employees'
            onClose={() => { if (!busy) onClose() }}
            onSubmit={run}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Making the file...' : 'Export'}</Button></>}
        >
            {problem ? <div className='emp-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
            <fieldset className='emp-choice'>
                <legend>Who</legend>
                {Choice({ name: 'who', value: 'shown', chosen: who, onChoose: setWho, disabled: !shown.length, label: `The list on screen, ${count(shown)}`, note: 'With the tab, search, filters and order you have chosen.' })}
                {Choice({ name: 'who', value: 'all', chosen: who, onChoose: setWho, label: `Everyone, ${count(people)}`, note: 'Current and dismissed.' })}
            </fieldset>
            <fieldset className='emp-choice'>
                <legend>File</legend>
                {Choice({ name: 'format', value: 'excel', chosen: format, onChoose: setFormat, label: 'Excel', note: `Every detail${canSeePay ? ', with salary and bank details' : ' you can see'}. It can be changed and imported again.` })}
                {Choice({ name: 'format', value: 'pdf', chosen: format, onChoose: setFormat, label: 'PDF', note: 'The columns of the list, for printing.' })}
            </fieldset>
        </Dialog>
    )
}

export default EmployeeExport
