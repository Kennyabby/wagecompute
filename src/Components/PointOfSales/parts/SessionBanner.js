import React from 'react'
import { IoPlayCircle, IoStopCircle, IoTimeOutline, IoHourglassOutline } from 'react-icons/io5'

// A solid colour bar, so the state of the session can be told from across the
// counter without reading it. The Tag used elsewhere was too quiet for this.
const LOOK = {
    live: { title: 'Session live', Icon: IoPlayCircle },
    over: { title: 'Past closing hour', Icon: IoHourglassOutline },
    ended: { title: 'Session ended', Icon: IoStopCircle },
    none: { title: 'No session started', Icon: IoStopCircle },
    checking: { title: 'Checking the session', Icon: IoTimeOutline },
}

export const clockText = (value) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export const dayClockText = (value) => {
    const date = new Date(value)
    const today = new Date()
    return date.toDateString() === today.toDateString()
        ? clockText(value)
        : `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${clockText(value)}`
}

export const runningFor = (from, now) => {
    const minutes = Math.max(0, Math.floor((new Date(now).getTime() - new Date(from).getTime()) / 60000))
    const hours = Math.floor(minutes / 60)
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

// The short labels used by the pill on the order screen.
const SHORT = { over: 'Past closing hour', ended: 'Session ended', none: 'No session', checking: 'Checking session' }

const SessionBanner = ({ state, person, place, start, end, closes, now, action, hint, compact = false, onOpen }) => {
    const { title, Icon } = LOOK[state] || LOOK.none
    let detail = ''
    if (state === 'live') {
        detail = `${place ? `${place}. ` : ''}Started ${dayClockText(start)}, running ${runningFor(start, now)}.${closes ? ` Closes at ${dayClockText(closes)}.` : ''}`
    } else if (state === 'over') {
        detail = `The closing hour passed${closes ? ` at ${dayClockText(closes)}` : ''}. New orders cannot be placed until this session is ended and a new one started.`
    } else if (state === 'ended') {
        detail = `${end ? `Ended ${dayClockText(end)}. ` : ''}New orders cannot be placed until a session is started.`
    } else if (state === 'none') {
        detail = 'New orders cannot be placed until a session is started.'
    }
    if (compact) {
        // Sits beside the table name, so the order screen keeps its height
        // for the products and the header buttons stay in view.
        const label = state === 'live' ? `Session live, ${runningFor(start, now)}` : SHORT[state] || SHORT.none
        const full = [title + (person ? ` for ${person}` : ''), detail, hint].filter(Boolean).join(' ')
        const inner = (
            <>
                {state === 'live' ? <span className='till-pulse' aria-hidden='true' /> : <Icon aria-hidden='true' />}
                {label}
            </>
        )
        return onOpen
            ? <button type='button' className={`till-live-pill is-${state}`} title={`${full} Tap to open all sessions.`} aria-label={`${full} Open all sessions.`} onClick={onOpen}>{inner}</button>
            : <span className={`till-live-pill is-${state}`} role='status' title={full} aria-label={full}>{inner}</span>
    }
    return (
        <div className={`till-live is-${state}`} role='status' aria-live='polite'>
            <span className='till-live-icon' aria-hidden='true'>
                {state === 'live' ? <span className='till-pulse' /> : <Icon />}
            </span>
            <div className='till-live-text'>
                <strong>{title}{person ? <span> for {person}</span> : null}</strong>
                {detail ? <small>{detail}{hint ? ` ${hint}` : ''}</small> : null}
            </div>
            {action ? <div className='till-live-action'>{action}</div> : null}
        </div>
    )
}

export default SessionBanner
