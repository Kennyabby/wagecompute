import './kit.css'
import './StatusPage.css'

/**
 * A page with one message and what to do next: a paused workspace, a
 * payment being checked, a workspace that cannot be found. One centred card
 * on a grey page, so these screens read the same wherever they appear.
 *
 * icon: a react-icons element. tone: '' | 'good' | 'warn' | 'bad'.
 * busy: the icon spins gently while something is still being checked.
 */
const StatusPage = ({ icon, tone = '', busy = false, title, lead, children }) => (
    <div className='ux st-page'>
        <main className='st-card' aria-busy={busy || undefined}>
            {icon ? <div className={`st-icon ${tone ? `is-${tone}` : ''} ${busy ? 'is-busy' : ''}`} aria-hidden='true'>{icon}</div> : null}
            <h1>{title}</h1>
            {lead ? <p className='st-lead'>{lead}</p> : null}
            {children}
        </main>
    </div>
)

export default StatusPage
