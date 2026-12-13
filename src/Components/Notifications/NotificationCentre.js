import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IoCheckmarkDone, IoChevronForward, IoRefresh } from 'react-icons/io5'
import { MdNotificationsNone } from 'react-icons/md'
import { Button, Empty, Loading, Paged, SlideOver, Switch, Tag } from '../Shared/ui/kit'
import { GROUPS } from './notificationRules'
import './NotificationCentre.css'

const TONES = { bad: 'Urgent', warn: 'To do', good: 'Good news', info: 'For information' }
const ago = (at) => {
    const minutes = Math.round((Date.now() - at) / 60000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} min ago`
    if (minutes < 1440) return `${Math.round(minutes / 60)} hr ago`
    return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The bell and its count. `unread` comes from useNotifications. */
export const NotificationBell = ({ unread, onClick, className = '', ...rest }) => (
    <button type='button' className={`ux-bell ${className}`} onClick={onClick} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title='Notifications' {...rest}>
        <MdNotificationsNone aria-hidden='true' />
        {unread ? <span aria-hidden='true'>{unread > 99 ? '99+' : unread}</span> : null}
    </button>
)

const NotificationCentre = ({ entries, unread, markRead, refresh, checking, checkedAt, onClose, onAction, onOpen }) => {
    const navigate = useNavigate()
    const [group, setGroup] = useState('all')
    const [unreadOnly, setUnreadOnly] = useState(false)
    const wanted = entries.filter((entry) => !unreadOnly || entry.unread)
    const groups = GROUPS.map(([key, label]) => ({ key, label, rows: wanted.filter((entry) => entry.group === key), unread: entries.filter((entry) => entry.group === key && entry.unread).length }))
    const shown = groups.filter((item) => item.rows.length && (group === 'all' || item.key === group))

    const open = (entry) => {
        markRead([entry])
        if (!entry.to && !entry.action) return
        onClose()
        if (entry.action) { onAction(entry.action); return }
        onOpen?.()
        navigate(entry.to, { state: entry.state ? { ...entry.state, asked: Date.now() } : null })
    }

    return (
        <SlideOver
            title='Notifications'
            subtitle={checking ? 'Checking for anything new...' : `${unread ? `${unread} unread` : 'All read'}${checkedAt ? `, checked ${ago(checkedAt).toLowerCase()}` : ''}`}
            onClose={onClose}
            footer={(
                <>
                    <Button onClick={refresh} disabled={checking}><IoRefresh /> {checking ? 'Checking...' : 'Check now'}</Button>
                    <Button variant='primary' disabled={!unread} onClick={() => markRead(entries.filter((entry) => entry.unread && (group === 'all' || entry.group === group)))}><IoCheckmarkDone /> {group === 'all' ? 'Mark all as read' : 'Mark these as read'}</Button>
                </>
            )}
        >
            <div className='note-groups' role='group' aria-label='Type of notification'>
                {[{ key: 'all', label: 'All', rows: wanted, unread }, ...groups].map((item) => (
                    <button key={item.key} type='button' aria-pressed={group === item.key} onClick={() => setGroup(item.key)}>
                        {item.label}{item.unread ? <span aria-label={`${item.unread} unread`}>{item.unread}</span> : null}
                    </button>
                ))}
            </div>
            <div className='note-only'><Switch label='Unread only' checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} /></div>

            {shown.map((item) => (
                <section className='note-section' key={item.key} aria-label={item.label}>
                    <h3 className='ux-section'>{item.label}</h3>
                    <div className='note-list'>
                        <Paged rows={item.rows} label={`${item.label.toLowerCase()} notifications`} size={group === 'all' ? 5 : 20} resetKey={`${group}|${unreadOnly}`}>{(rows) => (
                            <ul>
                                {rows.map((entry) => (
                                    <li key={entry.id} className={entry.unread ? 'is-unread' : ''}>
                                        <button type='button' onClick={() => open(entry)} title={entry.to || entry.action ? 'Open' : 'Mark as read'}>
                                            <span className='note-text'>
                                                <strong>{entry.title}{entry.unread ? <i role='img' aria-label='Unread' /> : null}</strong>
                                                <span>{entry.detail}</span>
                                                <span className='note-foot'><Tag tone={entry.tone}>{TONES[entry.tone] || TONES.info}</Tag>{entry.at ? ago(entry.at) : null}</span>
                                            </span>
                                            {entry.to || entry.action ? <IoChevronForward aria-hidden='true' /> : null}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}</Paged>
                    </div>
                </section>
            ))}
            {!shown.length ? (
                checking && !checkedAt ? <Loading label='Checking for notifications' rows={5} />
                    : <Empty title={unreadOnly ? 'Nothing unread' : 'Nothing needs you'}>{unreadOnly ? 'Turn off Unread only to see the rest.' : 'Approvals, low stock, open sessions and the like show up here.'}</Empty>
            ) : null}
        </SlideOver>
    )
}

export default NotificationCentre
