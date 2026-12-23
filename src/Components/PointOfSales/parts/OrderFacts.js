import React from 'react'
import { IoAlertCircleOutline, IoCloudDoneOutline, IoCloudOfflineOutline, IoCloudUploadOutline, IoLocationOutline, IoReceiptOutline } from 'react-icons/io5'
import Avatar from '../../Shared/lists/Avatar'
import './posParts.css'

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

/** Whether this table's changes have reached the server. Tapping it syncs now. */
export const SyncBadge = ({ sync, onSync }) => {
    const look = syncLook(sync || {})
    return (
        <button type='button' className={`till-sync is-${look.tone}`} title={look.help} aria-label={`${look.label}. ${look.help}`} onClick={onSync} disabled={!onSync}>
            <look.Icon aria-hidden='true' />
            <span>{look.label}</span>
        </button>
    )
}

/**
 * Who is handling the order, which order and where, as small pieces on the
 * title line, so they take no row of their own. The order's state and the
 * sync icon sit on the Order card.
 */
const OrderFacts = ({ handler, handlerNote, photo, orderNumber, place }) => (
    <span className='till-facts-row'>
        <span className='till-who' title={`Handled by ${handlerNote || handler}`}>
            <span className='till-avatar'><Avatar name={handler} photo={photo} /></span>
            <b>{handler}</b>
        </span>
        <span className='till-fact' title='Order number'><IoReceiptOutline aria-hidden='true' /><span className='till-fact-mono'>{orderNumber ? `#${orderNumber}` : 'New order'}</span></span>
        {place ? <span className='till-fact' title='Sales point'><IoLocationOutline aria-hidden='true' />{place}</span> : null}
    </span>
)

export default OrderFacts
