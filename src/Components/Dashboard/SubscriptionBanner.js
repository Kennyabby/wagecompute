import { useState } from 'react'
import { IoAlertCircle, IoClose, IoTime } from 'react-icons/io5'
import { Button } from '../Shared/ui/kit'

const dateOf = (value) => {
    const when = new Date(Number(value))
    return value && !Number.isNaN(when.getTime())
        ? when.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
        : ''
}

// Counts can arrive as strings or be missing for a moment after sign in, so
// the sentence drops the count instead of printing a placeholder.
const whenOf = (days) => {
    const count = Number(days)
    if (days === null || days === undefined || days === '' || Number.isNaN(count)) return 'soon'
    if (count <= 0) return 'today'
    if (count === 1) return 'tomorrow'
    return `in ${Math.ceil(count)} days`
}

const todayKey = () => new Date().toISOString().slice(0, 10)

// Hiding lasts until the end of the day on this device only. A warning that
// vanished for good would let a plan lapse without anyone noticing.
const hideKey = (company) => `wc:plan-banner-hidden:${company || 'workspace'}`

const hiddenToday = (company) => {
    try { return localStorage.getItem(hideKey(company)) === todayKey() } catch { return false }
}

const SubscriptionBanner = ({ state, company, admin, onOpenBilling }) => {
    const [hidden, setHidden] = useState(() => hiddenToday(company))
    const suspended = !!state?.isSuspended
    const trial = !!state?.trialActive && !state?.hasConfiguredSubscription

    if (!state || (hidden && !suspended)) return null

    const hide = () => {
        try { localStorage.setItem(hideKey(company), todayKey()) } catch { /* private mode: hide for this visit only */ }
        setHidden(true)
    }

    let title, detail, action
    if (state.manualPauseDB) {
        // Support paused it on purpose. Paying again does not lift that pause,
        // so a renew button here would take money and change nothing.
        title = 'This workspace is paused by support'
        detail = 'Modules stay closed until support reopens it. Contact support to find out why.'
        action = ''
    } else if (suspended) {
        title = 'This workspace is paused'
        detail = admin
            ? 'Modules stay closed until the plan is renewed. Billing in Settings still opens.'
            : 'Modules stay closed until the plan is renewed. Ask a workspace admin to renew it.'
        action = 'Renew the plan'
    } else if (trial) {
        const ends = dateOf(state.trialExpiresAt)
        title = `Your free trial ends ${whenOf(state.trialDaysRemaining)}`
        detail = admin
            ? `Choose a plan before ${ends || 'it ends'} so work carries on without a break.`
            : `Ask a workspace admin to choose a plan before ${ends || 'it ends'}.`
        action = 'Choose a plan'
    } else {
        const ends = dateOf(state.expiresAt)
        title = `Your plan ends ${whenOf(state.daysToExpiry)}`
        detail = admin
            ? `Renew before ${ends || 'it ends'} so work carries on without a break.`
            : `Ask a workspace admin to renew before ${ends || 'it ends'}.`
        action = 'Renew the plan'
    }

    const Icon = suspended ? IoAlertCircle : IoTime

    return (
        <div className={`ux shell-banner ${suspended ? 'critical' : 'warning'}`} role={suspended ? 'alert' : 'status'}>
            <Icon className='shell-banner-icon' aria-hidden='true' />
            <div className='shell-banner-text'>
                <strong>{title}</strong>
                <span>{detail}</span>
            </div>
            <div className='shell-banner-actions'>
                {admin && action && <Button small variant={suspended ? 'primary' : undefined} onClick={onOpenBilling}>{action}</Button>}
                {!suspended && (admin
                    ? <button type='button' className='shell-banner-close' onClick={hide} aria-label='Hide this until tomorrow' title='Hide until tomorrow'><IoClose aria-hidden='true' /></button>
                    : <Button small variant='quiet' onClick={hide}>Hide until tomorrow</Button>)}
            </div>
        </div>
    )
}

export default SubscriptionBanner
