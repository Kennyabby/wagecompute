import React from 'react'
import { Button } from '../Shared/ui/kit'
import { IoStopCircleOutline } from 'react-icons/io5'

// The End Session screens for anyone who is not an admin. They count without
// being told what the system expects: shown the expected figures, a cashier
// could type them back and the count would prove nothing.

// The total debt is itself a hint. Change one count, look at the total again,
// and the expected figure can be worked out. So the total may be seen for two
// sets of counts, the first and one correction, and then the counts lock.
// They are kept on the session, so closing the page or moving to another
// device does not start the two again.
export const COUNT_TRIES = 2

const amount = (value) => Number(value || 0)
const triesOf = (session) => (Array.isArray(session?.closingCount?.tries) ? session.closingCount.tries : [])

export const countsLocked = (session) => triesOf(session).length >= COUNT_TRIES

export const lastCounts = (session) => {
    const tries = triesOf(session)
    return tries.length ? { ...tries[tries.length - 1].counts } : {}
}

// The same session as held by two places: the one with more tries is newer.
export const withLatestCount = (session, other) => (
    triesOf(other).length > triesOf(session).length ? { ...session, closingCount: other.closingCount } : session
)

// Returns the counts the debt may be worked out from, and the record to save
// first when this is a new set. Looking again at the same counts uses nothing.
export const takeCount = (session, counted, payPoints, { by, at }) => {
    const tries = triesOf(session)
    const last = lastCounts(session)
    if (countsLocked(session)) return { counts: last, closingCount: null }
    const counts = {}
    payPoints.forEach((payPoint) => { counts[payPoint] = amount(counted[payPoint]) })
    if (tries.length && payPoints.every((payPoint) => amount(last[payPoint]) === counts[payPoint])) {
        return { counts, closingCount: null }
    }
    return { counts, closingCount: { tries: [...tries, { counts, by, at }] } }
}

const digital = (payPoints) => payPoints.filter((payPoint) => payPoint !== 'cash')

export const BlindCountFields = ({ payPoints, counted, onChange, disabled, locked }) => {
    const field = (payPoint, label, placeholder) => (
        <div className='ux-field' key={payPoint}>
            <label htmlFor={`count-${payPoint}`}>{label}</label>
            <input
                id={`count-${payPoint}`}
                className='ux-input'
                type='number'
                inputMode='decimal'
                name={payPoint}
                value={counted[payPoint] ?? ''}
                placeholder={placeholder}
                onChange={onChange}
                disabled={disabled || locked}
            />
        </div>
    )
    return (
        <>
            <p className='ux-note'>
                {locked
                    ? 'These counts are locked. If one is wrong, ask an admin to correct it and end the session.'
                    : 'Enter what you counted for each pay point. One left empty is taken as 0.'}
            </p>
            <div className='till-fields'>
                {digital(payPoints).map((payPoint) => field(payPoint, payPoint.toUpperCase(), 'Counted'))}
                {payPoints.includes('cash') ? field('cash', 'Cash, including the opening cash', 'Counted cash') : null}
            </div>
        </>
    )
}

export const BlindReview = ({ debt, toAccounts = false, choice = null, waiting = false, locked, loading, onBack, onEnd }) => (
    <>
        <div className={debt > 0 ? 'till-sum is-over' : 'till-sum'}>
            <span>{toAccounts ? 'Short in total if this session is ended now' : 'Total debt if this session is ended now'}</span>
            <strong>{`₦${Number(debt || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`}</strong>
        </div>
        {choice}
        <p className='ux-note'>
            {locked
                ? 'The counts are now locked. If one is wrong, ask an admin to correct it and end the session.'
                : 'You can correct your counts once. After that they are locked.'}
        </p>
        <div className='till-dialog-actions'>
            <Button onClick={onBack} disabled={loading}>{locked ? 'Close' : 'Back to edit'}</Button>
            <Button variant='primary' className='till-stop' onClick={onEnd} disabled={loading || waiting}><IoStopCircleOutline /> {loading ? 'Ending...' : 'End session'}</Button>
        </div>
    </>
)

// For admins: what was counted first, what it was changed to, and by whom.
export const CountHistory = ({ session, nameOf }) => {
    const tries = triesOf(session)
    if (!tries.length) return null
    return (
        <div className="pos-count-history">
            <h4>Counts entered before closing</h4>
            {tries.map((entry, index) => (
                <div key={`${entry.at}-${index}`}>
                    <strong>{index === 0 ? 'First count' : 'Corrected count'}</strong>
                    <span>{` by ${nameOf(entry.by)}, ${new Date(entry.at).toLocaleString()}`}</span>
                    <ul>
                        {Object.entries(entry.counts || {}).map(([payPoint, value]) => {
                            const before = index ? amount(tries[index - 1].counts?.[payPoint]) : amount(value)
                            return (
                                <li key={payPoint} className={before !== amount(value) ? 'changed' : ''}>
                                    {`${payPoint.toUpperCase()}: ₦${amount(value).toLocaleString()}${before !== amount(value) ? ` (was ₦${before.toLocaleString()})` : ''}`}
                                </li>
                            )
                        })}
                    </ul>
                </div>
            ))}
        </div>
    )
}
