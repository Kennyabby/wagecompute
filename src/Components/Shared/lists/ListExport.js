import { useState } from 'react'
import { Button, Dialog, Notice } from '../ui/kit'
import { downloadList } from './listSheets'
import './lists.css'

/**
 * The list as a file. The server sends the rows, so it decides what the
 * person may take and keeps a record of it.
 *
 * idOf: what the server knows a row by. pdfColumns: given the rows, the
 * columns to print, each { key, label, text(row) }.
 * words: { sheet, one, many } for the file, and { title, legend, all, allNote,
 *   excelNote } for this window.
 */
const ListExport = ({ path, words, ask, shown, everything, idOf, pdfColumns, company, onClose }) => {
    const count = (list) => `${list.length.toLocaleString()} ${list.length === 1 ? words.one : words.many}`
    const [who, setWho] = useState(shown.length ? 'shown' : 'all')
    const [format, setFormat] = useState('excel')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')

    const run = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        try {
            const chosen = who === 'shown' ? shown : everything
            const resp = await ask(`${path}/export`, { ids: chosen.map(idOf), format })
            if (resp.err || !resp.rows) { setProblem(resp.mess || 'The list could not be exported. Please try again.'); return }
            const day = new Date().toLocaleDateString('en-CA')
            if (format === 'excel') await downloadList(resp, day, words)
            else {
                const chosenColumns = pdfColumns(resp.rows)
                const columns = chosenColumns.map((column) => ({ name: column.label, reference: column.key }))
                const rows = resp.rows.map((row) => Object.fromEntries(chosenColumns.map((column) => [column.key, String(column.text(row) ?? '')])))
                const { generatePDF } = await import('../../../utils/exportUtils')
                const made = await generatePDF(rows, columns, { name: company, address: '', phone: '', email: '' }, null, words.sheet)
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
            title={words.title}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={run}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Making the file...' : 'Export'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
            <fieldset className='ux-choice'>
                <legend>{words.legend}</legend>
                {Choice({ name: 'who', value: 'shown', chosen: who, onChoose: setWho, disabled: !shown.length, label: `The list on screen, ${count(shown)}`, note: 'With the tab, search, filters and order you have chosen.' })}
                {Choice({ name: 'who', value: 'all', chosen: who, onChoose: setWho, label: `${words.all}, ${count(everything)}`, note: words.allNote })}
            </fieldset>
            <fieldset className='ux-choice'>
                <legend>File</legend>
                {Choice({ name: 'format', value: 'excel', chosen: format, onChoose: setFormat, label: 'Excel', note: words.excelNote })}
                {Choice({ name: 'format', value: 'pdf', chosen: format, onChoose: setFormat, label: 'PDF', note: 'The columns of the list, for printing.' })}
            </fieldset>
        </Dialog>
    )
}

export default ListExport
