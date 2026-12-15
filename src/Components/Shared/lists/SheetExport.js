import { useState } from 'react'
import { Button, Dialog, Notice } from '../ui/kit'
import { downloadCsv, downloadList } from './listSheets'
import './lists.css'

const Choice = ({ name, value, chosen, onChoose, disabled, label, note }) => (
    <label className='ux-check'>
        <input type='radio' name={name} value={value} checked={chosen === value} disabled={disabled} onChange={() => onChoose(value)} />
        <span>{label}{note ? <small>{note}</small> : null}</span>
    </label>
)

/**
 * Saves what a page already holds, or can ask for, as Excel or CSV. `file` is
 * the end of the file's name. choices: [{ key, label, note, sheet, make }],
 * where make() answers { columns, rows }, or throws a sentence to show.
 */
const SheetExport = ({ title, file, choices, onClose }) => {
    const [which, setWhich] = useState(choices[0].key)
    const [format, setFormat] = useState('xlsx')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const run = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        let answer
        const choice = choices.find(({ key }) => key === which)
        try {
            answer = await choice.make()
        } catch (error) {
            setProblem(error.message || 'The rows could not be loaded. Please try again.')
            setBusy(false)
            return
        }
        try {
            await (format === 'csv' ? downloadCsv : downloadList)(answer, file, { sheet: choice.sheet })
            onClose()
        } catch (error) {
            setProblem('The file could not be made. Please try again.')
            setBusy(false)
        }
    }
    return (
        <Dialog
            title={title}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={run}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Making the file...' : 'Export'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
            {choices.length > 1 ? (
                <fieldset className='ux-choice'>
                    <legend>What</legend>
                    {choices.map(({ key, label, note }) => <Choice key={key} name='which' value={key} chosen={which} onChoose={setWhich} disabled={busy} label={label} note={note} />)}
                </fieldset>
            ) : <p>{choices[0].note}</p>}
            <fieldset className='ux-choice'>
                <legend>File</legend>
                <Choice name='format' value='xlsx' chosen={format} onChoose={setFormat} disabled={busy} label='Excel' />
                <Choice name='format' value='csv' chosen={format} onChoose={setFormat} disabled={busy} label='CSV' />
            </fieldset>
        </Dialog>
    )
}

export default SheetExport
