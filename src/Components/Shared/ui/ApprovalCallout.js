import { IoArrowForward, IoNotifications } from 'react-icons/io5'
import './ApprovalCallout.css'

// The banner at the top of a module when something there waits for the
// signed-in user's approval. It is meant to be hard to miss: a coloured
// band, a bell that pulses, the count, and one button per place to click,
// named for where it goes. Shown only while there is something to decide.
//
// items: [{ key, label, count, open: 'Open transfer orders', onOpen }]
const ApprovalCallout = ({ items = [], module = '' }) => {
    const shown = items.filter((item) => Number(item.count) > 0)
    const total = shown.reduce((sum, item) => sum + Number(item.count), 0)
    if (!total) return null
    return (
        <section className='ux-approval-callout' role='status' aria-live='polite' aria-label={`${total} waiting for your approval${module ? ` in ${module}` : ''}`}>
            <span className='ux-approval-bell' aria-hidden='true'><IoNotifications /><span className='ux-approval-dot' /></span>
            <div className='ux-approval-text'>
                <strong>{total === 1 ? '1 request needs your approval' : `${total} requests need your approval`}</strong>
                <span>{shown.map((item) => `${item.count} ${item.label}`).join(', ')}. Open them below to approve or turn them down.</span>
            </div>
            <div className='ux-approval-actions'>
                {shown.map((item) => (
                    <button key={item.key} type='button' className='ux-btn is-small ux-approval-go' onClick={item.onOpen}>
                        {item.open} <span className='ux-approval-count'>{item.count}</span> <IoArrowForward aria-hidden='true' />
                    </button>
                ))}
            </div>
        </section>
    )
}

export default ApprovalCallout
