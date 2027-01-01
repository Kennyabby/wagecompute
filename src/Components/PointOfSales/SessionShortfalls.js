import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Paged } from '../Shared/ui/kit'
import { ShortageAccounts, linesInWords, nameOfAccount, settledLines } from '../Shared/staffDebt'

const naira = (value) => `₦${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`

// The sessions that closed short while staff are not charged, and the account
// each shortage goes to. Whoever runs the Session Manager picks or changes it
// here. After the sales day is posted a change is posted as an adjustment
// (wageserver StaffDebt/staffDebtRoutes.js sessionAccounts).
const SessionShortfalls = ({ sessions, accounts, defaultAccount, mayChoose, nameOf, onSaved }) => {
    const { fetchServer, server } = useContext(ContextProvider)
    const [open, setOpen] = useState(null)
    const [lines, setLines] = useState([])
    const [saving, setSaving] = useState(false)
    const [said, setSaid] = useState({})
    const short = (sessions || []).filter((session) => session.end && Number(session.shortfall) > 0)
    if (!short.length) return null

    const save = async (session) => {
        setSaving(true)
        const resp = await Promise.resolve(fetchServer('POST', { start: session.start, lines: settledLines(lines, session.shortfall) }, 'staffDebt/sessionAccounts', server)).catch(() => null)
        setSaving(false)
        setSaid({ [session.start]: { bad: !resp?.ok, text: resp?.mess || 'It was not saved. Check the internet connection and try again.' } })
        if (!resp?.ok) return
        setOpen(null)
        onSaved(resp.session)
    }

    return (
        <section className='pr-block sd-shortfalls' aria-label='Shortages to put to an account'>
            <h3 className='ux-section'>Shortages and the accounts they go to</h3>
            <p className='ux-note'>{`Staff are not charged for these. One with no account chosen goes to ${defaultAccount ? nameOfAccount(accounts, defaultAccount) : 'the default account'} when the sales day is posted.`}</p>
            <div className='pr-frame'>
                <Paged rows={short} label='short sessions' size={10}>{(shown) => (
                    <ul className='sd-list'>
                        {shown.map((session) => (
                            <li key={session.start}>
                                <div>
                                    <strong>{`${naira(session.shortfall)} short`}</strong>
                                    <span>{`${nameOf(session.employee_id)}${session.wrh ? `, ${session.wrh}` : ''}. ${new Date(session.start).toLocaleString()}`}</span>
                                    <span>{session.shortfallLines?.length ? `Put to ${linesInWords(session.shortfallLines, accounts)}` : 'No account chosen yet'}</span>
                                    {session.shortfallNote ? <span>{`Note: ${session.shortfallNote}`}</span> : null}
                                    {said[session.start] ? <span role='status' className={said[session.start].bad ? 'is-bad' : 'is-good'}>{said[session.start].text}</span> : null}
                                </div>
                                {mayChoose && open !== session.start ? <Button small onClick={() => { setOpen(session.start); setLines(session.shortfallLines?.length ? session.shortfallLines : [{ accountCode: defaultAccount || '', amount: session.shortfall }]) }}>{session.shortfallLines?.length ? 'Change account' : 'Choose account'}</Button> : null}
                                {open === session.start ? (
                                    <div className='sd-edit'>
                                        <ShortageAccounts total={session.shortfall} lines={lines} onChange={setLines} accounts={accounts} disabled={saving} />
                                        <div className='till-dialog-actions'>
                                            <Button small disabled={saving} onClick={() => setOpen(null)}>Cancel</Button>
                                            <Button small variant='primary' disabled={saving || !settledLines(lines, session.shortfall).length} onClick={() => save(session)}>{saving ? 'Saving...' : 'Save account'}</Button>
                                        </div>
                                    </div>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                )}</Paged>
            </div>
        </section>
    )
}

export default SessionShortfalls
