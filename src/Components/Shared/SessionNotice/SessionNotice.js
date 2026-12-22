import { useEffect, useState } from 'react'
import { twoDp } from '../../../Resources/twoDp'
import { IoAlertCircle, IoCheckmarkCircle, IoClose, IoInformationCircle, IoWarning } from 'react-icons/io5'
import './SessionNotice.css'

// A message about opening or closing a session that stays long enough to act
// on. It has no backdrop: the orders it names can be opened and finished
// while it is still up. The person closes it, or it goes by itself.
export const NOTICE_MS = 10 * 60 * 1000

const TONE_ICON = { info: IoInformationCircle, warn: IoWarning, good: IoCheckmarkCircle }

const Fields = ({ fields }) => (!fields?.length ? null : (
    <dl className="session-fields">
        {fields.map(({ label, value }) => (
            <div key={label} className={Array.isArray(value) ? 'wide' : ''}>
                <dt>{label}</dt>
                <dd>{[].concat(value).join(', ')}</dd>
            </div>
        ))}
    </dl>
))

/** Orders, sessions or devices, one card each. */
const NoticeLines = ({ lines }) => (
    <ul className="session-lines">
        {lines.map((line, index) => (
            <li key={`${line.key}-${index}`}>
                <div className="session-line-head">
                    <strong>{line.main}{line.sub && <small>{line.sub}</small>}</strong>
                    {line.amount && <strong>{typeof line.amount === 'number' ? twoDp(line.amount).toLocaleString() : line.amount}</strong>}
                </div>
                {line.need && <span className="session-line-need">{line.need}</span>}
                {line.detail && <p>{line.detail}</p>}
                <Fields fields={line.fields} />
            </li>
        ))}
    </ul>
)

// How many cards fit beside the heading, the note and the buttons, so a long
// list is turned page by page and nobody has to scroll a small box. Sizes are
// the card and frame heights in SessionNotice.css, with room to wrap.
const CARD_HEIGHT = 190
const FRAME_HEIGHT = 330
export const cardsPerPage = (width, height) => {
    const columns = width >= 760 ? 2 : 1
    return columns * Math.max(1, Math.floor((height - FRAME_HEIGHT) / CARD_HEIGHT))
}

/** The part of each list that falls on one page, leaving out lists with none. */
export const pageOfLists = (lists, page, size) => {
    let before = 0
    return lists.map((list) => {
        const from = Math.max(0, page * size - before)
        const to = Math.max(0, (page + 1) * size - before)
        before += list.lines.length
        return { ...list, lines: list.lines.slice(from, to) }
    }).filter((list) => list.lines.length)
}

const SessionNotice = ({ notice, onClose }) => {
    const [page, setPage] = useState(0)
    const [screen, setScreen] = useState({ width: window.innerWidth, height: window.innerHeight })

    useEffect(() => {
        const measure = () => setScreen({ width: window.innerWidth, height: window.innerHeight })
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
    }, [])

    useEffect(() => {
        setPage(0)
        if (!notice) return undefined
        const timer = setTimeout(onClose, NOTICE_MS)
        return () => clearTimeout(timer)
        // onClose is remade on every render of the page behind this.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notice])

    if (!notice) return null
    const lists = notice.lists || []
    const total = lists.reduce((sum, list) => sum + list.lines.length, 0)
    const size = cardsPerPage(screen.width, screen.height)
    const pages = Math.max(1, Math.ceil(total / size))
    // A wider screen can leave fewer pages than the one being read.
    const current = Math.min(page, pages - 1)
    const cards = lists.some((list) => list.lines.length > 1)
    return (
        <section className={`session-notice ${notice.tone || 'error'}${cards ? ' many' : ''}`} role={notice.tone === 'info' ? 'status' : 'alert'} aria-label={notice.title}>
            <header className="session-notice-head">
                {(() => { const Icon = TONE_ICON[notice.tone] || IoAlertCircle; return <Icon className="session-notice-icon" aria-hidden="true" /> })()}
                <h3>{notice.title}</h3>
                <button type="button" onClick={onClose} aria-label="Close message"><IoClose /></button>
            </header>
            <div className="session-notice-body">
                {notice.message && <p>{notice.message}</p>}
                {pageOfLists(lists, current, size).map((list) => (
                    <div className="session-notice-list" key={list.title}>
                        <h4>{list.title}</h4>
                        {list.next && <p>{list.next}</p>}
                        <Fields fields={list.fields} />
                        <NoticeLines lines={list.lines} />
                    </div>
                ))}
            </div>
            {pages > 1 && (
                <nav className="session-notice-pages" aria-label="Pages">
                    <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0}>Previous</button>
                    <span>{`${current * size + 1} to ${Math.min(total, (current + 1) * size)} of ${total}`}</span>
                    <button type="button" onClick={() => setPage(current + 1)} disabled={current === pages - 1}>Next</button>
                </nav>
            )}
            {notice.next && <p className="session-notice-next"><span>What to do</span>{notice.next}</p>}
            <footer>
                <span>{`As of ${new Date(notice.at || Date.now()).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`}</span>
                <button type="button" className="is-main" onClick={onClose}>Close</button>
            </footer>
        </section>
    )
}

export default SessionNotice
