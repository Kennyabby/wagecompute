import React from 'react'
import { IoAlertCircleOutline, IoCloudDoneOutline, IoCloudOfflineOutline, IoCloudUploadOutline, IoLocationOutline, IoReceiptOutline } from 'react-icons/io5'
import { Tag } from '../../Shared/ui/kit'
import './posParts.css'

const initialsOf = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase()

/**
 * What the sync icon says. Offline beats waiting, because nothing can be
 * sent until the device is back online, and refused beats both, because
 * someone has to act on it.
 */
export const syncLook = ({ waiting = 0, refused = 0, online = true, live = true }) => {
    const changes = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`
    if (refused) return { tone: 'bad', Icon: IoAlertCircleOutline, label: `${changes(refused)} refused`, help: 'The server turned these down. Open All orders or Sync now to see why.' }
    if (!online || !live) return { tone: 'off', Icon: IoCloudOfflineOutline, label: waiting ? `Offline, ${changes(waiting)} kept here` : 'Offline', help: waiting ? 'Saved on this device. They go to the server when it is back online.' : 'Nothing is waiting. New changes are kept on this device until it is back online.' }
    if (waiting) return { tone: 'warn', Icon: IoCloudUploadOutline, label: `${changes(waiting)} waiting to sync`, help: 'Saved on this device and on the way to the server. Tap to send now.' }
    return { tone: 'good', Icon: IoCloudDoneOutline, label: 'Synced', help: 'Every change at this table has reached the server.' }
}

/**
 * The order screen's facts as a row instead of a sentence: who is handling
 * it, the order, where, its state and whether this table's changes have
 * reached the server. Spans only, since it sits in the page head's line of help.
 */
const OrderFacts = ({ handler, handlerNote, orderNumber, place, state, stateTone, sync, onSync }) => {
    const look = syncLook(sync || {})
    return (
        <span className='till-facts-row'>
            <span className='till-who' title={handlerNote || handler}>
                <span className='till-avatar' aria-hidden='true'>{initialsOf(handler)}</span>
                <span className='till-who-text'>
                    <small>Handled by</small>
                    <b>{handler}</b>
                </span>
            </span>
            {orderNumber ? <span className='till-fact' title='Order number'><IoReceiptOutline aria-hidden='true' /><span className='till-fact-mono'>#{orderNumber}</span></span> : <span className='till-fact'><IoReceiptOutline aria-hidden='true' />New order</span>}
            {place ? <span className='till-fact' title='Sales point'><IoLocationOutline aria-hidden='true' />{place}</span> : null}
            {state ? <Tag tone={stateTone}>{state}</Tag> : null}
            <button type='button' className={`till-sync is-${look.tone}`} title={look.help} aria-label={`${look.label}. ${look.help}`} onClick={onSync} disabled={!onSync}>
                <look.Icon aria-hidden='true' />
                <span>{look.label}</span>
            </button>
        </span>
    )
}

export default OrderFacts
