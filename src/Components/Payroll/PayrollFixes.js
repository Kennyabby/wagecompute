import { useState } from 'react'
import { Button, Dialog } from '../Shared/ui/kit'
import { figure, money, monthText, worries } from './payrollFields'
import { twoDp } from '../../Resources/twoDp'

/**
 * What is wrong with a person's pay, each with the way to put it right.
 * candidates: staff of the month without attendance, the likeliest owners of a
 * clock ID nobody has. onFix(path, body) answers a sentence when it fails.
 */
const PayrollFixes = ({ line, candidates, disabled, changed, maySetPay, openPerson, onWorkOut, onCarry, onFix }) => {
    const [owner, setOwner] = useState('')
    const [days, setDays] = useState(String(line.expected))
    const [busy, setBusy] = useState(false)
    const [asking, setAsking] = useState(false)
    const off = disabled || busy
    const fix = async (path, body) => { setBusy(true); if (await onFix(path, body)) setBusy(false) }
    // Stock shortages have their own notice, beside the box they go into.
    const list = worries(line).filter(({ key }) => key !== 'stock')
    if (!list.length) return null
    const toRecord = (label) => (openPerson && maySetPay ? <Button small disabled={off} onClick={openPerson}>{label}</Button> : <span className='ux-note'>Ask an admin, who can add it to their record.</span>)
    const ways = {
        unlisted: ['The clock has an ID that no employee has, so nobody is paid for these days. Say whose they are, or take them off.', (
            <>
                <select className='ux-input' aria-label='Whose days these are' value={owner} disabled={off} onChange={(event) => setOwner(event.target.value)}>
                    <option value=''>Choose the employee</option>
                    {candidates.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.id})</option>)}
                </select>
                <Button small variant='primary' disabled={off || !owner} onClick={() => fix('payroll/relink', { to: owner })}>Give them the days</Button>
                <Button small disabled={off} onClick={() => setAsking(true)}>Take off this month</Button>
            </>
        )],
        salary: ['Their days would cost nothing in the accounts, so this slip cannot be saved yet. Add a salary and the days are paid from it at once. If they are not meant to be paid, say so.', (
            <>
                {toRecord('Add their salary')}
                <Button small disabled={off || changed} onClick={() => fix('payroll/notPaid', { notPaid: true })}>Not paid this month</Button>
            </>
        )],
        pay: ['The month was posted without pay, so the accounts show no salary cost.', <Button small variant='primary' disabled={off} onClick={onWorkOut}>Work out pay</Button>],
        owes: [`Nothing is paid this month, and ${money(-line.net)} goes to next month as previous debt.`, <Button small variant='primary' disabled={off} onClick={onCarry}>Save and carry it over</Button>],
        bank: ['They are left without an account on the bank payment list.', toRecord('Add bank details')],
        days: [`${figure(line.days)} days worked, and ${figure(line.expected)} expected. Change it if the clock has a day twice.`, (
            <>
                <input className='ux-input' type='number' min={0} max={line.monthDays} step={0.5} aria-label='Correct number of days' value={twoDp(days)} disabled={off} onChange={(event) => setDays(event.target.value)} />
                <Button small variant='primary' disabled={off || changed || days === ''} onClick={() => fix('payroll/days', { days })}>Change the days</Button>
                <Button small disabled={off || changed} onClick={() => fix('payroll/days', { asTheyAre: true })}>{figure(line.days)} is right</Button>
            </>
        )],
    }
    return (
        <>
            <ul className='pay-fixes' aria-label='To put right'>
                {list.map(({ key, text }) => <li key={key}><div><strong>{text}</strong><span className='ux-note'>{ways[key][0]}</span></div><div className='pay-fix-do'>{ways[key][1]}</div></li>)}
            </ul>
            {asking ? (
                <Dialog title={`Take ID ${line.id} off ${monthText(line)}?`} onClose={() => setAsking(false)} onSubmit={() => { setAsking(false); fix('payroll/relink', { to: '' }) }} footer={<><Button onClick={() => setAsking(false)}>Keep it</Button><Button variant='danger' type='submit'>Take it off</Button></>}>
                    <p>{figure(line.days)} days go with it. The clock's own rows stay on the attendance, so it can still be traced.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default PayrollFixes
