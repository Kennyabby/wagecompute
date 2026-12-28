import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IoChevronBack, IoChevronForward, IoClose, IoSearch } from 'react-icons/io5'
import { pageNumbers, pageOf } from './paging'
import { useKept } from './place'
import './kit.css'

// The parts every internal page is built from. Looks live in kit.css; the
// page owns all state and decides what each control does.

const join = (...names) => names.filter(Boolean).join(' ')

/** variant: primary (one per view), secondary, quiet or danger. */
export const Button = ({ variant = 'secondary', small = false, iconOnly = false, type = 'button', className = '', children, ...rest }) => (
    <button
        type={type}
        className={join('ux-btn', variant !== 'secondary' && `is-${variant}`, small && 'is-small', iconOnly && 'is-icon', className)}
        {...rest}
    >
        {children}
    </button>
)

/** A labelled control. Its child is the input or select the label is for. */
export const Field = ({ label, hint, wide = false, children }) => {
    const id = useId()
    const hintId = `${id}-hint`
    return (
        <div className={join('ux-field', wide && 'is-wide')}>
            <label htmlFor={id}>{label}</label>
            {cloneElement(children, {
                id,
                className: join('ux-input', children.props.className),
                'aria-describedby': hint ? hintId : undefined,
            })}
            {hint ? <span className='ux-note' id={hintId}>{hint}</span> : null}
        </div>
    )
}

export const Check = ({ label, note, disabled, title, ...input }) => (
    <label className={join('ux-check', disabled && 'is-disabled')} title={title}>
        <input type='checkbox' disabled={disabled} {...input} />
        <span>{label}{note ? <small>{note}</small> : null}</span>
    </label>
)

export const Switch = ({ label, hint, disabled, ...input }) => (
    <label className={join('ux-switch-row', disabled && 'is-disabled')}>
        <span className='ux-switch-text'>{label}{hint ? <span className='ux-note'>{hint}</span> : null}</span>
        <span className='ux-switch'>
            <input type='checkbox' role='switch' disabled={disabled} {...input} />
            <i aria-hidden='true' />
        </span>
    </label>
)

export const SearchBox = ({ label, ...input }) => (
    <div className='ux-search'>
        <IoSearch aria-hidden='true' />
        <input type='search' className='ux-input' placeholder={label} aria-label={label} {...input} />
    </div>
)

export const Tag = ({ tone = '', children }) => <span className={join('ux-tag', tone && `is-${tone}`)}>{children}</span>

/** Title, one line of help and the actions of a page section. */
export const SectionHead = ({ title, description, actions, sticky = false }) => (
    <div className={join('ux-head', sticky && 'is-sticky')}>
        <div className='ux-head-text'>
            <h2 className='ux-title'>{title}</h2>
            {description ? <p>{description}</p> : null}
        </div>
        {actions ? <div className='ux-actions'>{actions}</div> : null}
    </div>
)

export const Card = ({ title, description, actions, footer, flush = false, className = '', children }) => (
    <section className={join('ux-card', className)}>
        {title ? (
            <div className='ux-card-head'>
                <div>
                    <h3 className='ux-section'>{title}</h3>
                    {description ? <p>{description}</p> : null}
                </div>
                {actions ? <div className='ux-actions'>{actions}</div> : null}
            </div>
        ) : null}
        {children ? <div className={flush ? 'ux-card-flush' : 'ux-card-body'}>{children}</div> : null}
        {footer ? <div className='ux-card-foot'>{footer}</div> : null}
    </section>
)

/**
 * One figure with what it is made of. onOpen makes the whole tile open
 * something; openLabel says what when the label alone does not.
 * change: { text, tone: 'good' | 'bad', title }. rows: [[name, value]].
 */
export const Stat = ({ label, value, loading = false, tone = '', change, note, rows = [], onOpen, openLabel }) => (
    <div className={join('ux-stat', onOpen && 'is-link')}>
        {onOpen
            ? <button type='button' className='ux-stat-label' onClick={onOpen} title={openLabel} aria-label={openLabel ? `${label}. ${openLabel}` : undefined}>{label}<IoChevronForward aria-hidden='true' /></button>
            : <span className='ux-stat-label'>{label}</span>}
        {loading ? <Bone /> : (
            <>
                <strong className={join('ux-stat-value', tone && `is-${tone}`)}>{value}</strong>
                {change ? <span className={join('ux-stat-change', change.tone && `is-${change.tone}`)} title={change.title}>{change.text}</span> : null}
                {note ? <span className='ux-note'>{note}</span> : null}
                {rows.length ? <dl>{rows.map(([name, figure], index) => <div key={`${name}-${index}`}><dt>{name}</dt><dd>{figure}</dd></div>)}</dl> : null}
            </>
        )}
    </div>
)

/**
 * A drop-down that takes more than one choice, ticked rather than picked with
 * Ctrl held. value is a list; an empty one means no limit.
 */
export const PickMany = ({ label, options, value, onChange, all = 'All' }) => {
    const id = useId()
    const ref = useRef(null)
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState('')
    useEffect(() => {
        if (!open) return undefined
        const away = (event) => { if (!ref.current?.contains(event.target)) setOpen(false) }
        document.addEventListener('mousedown', away)
        return () => document.removeEventListener('mousedown', away)
    }, [open])
    const text = value.length === 0 ? all : value.length === 1 ? (options.find(([key]) => key === value[0])?.[1] || value[0]) : `${value.length} chosen`
    const shown = options.filter(([, name]) => String(name).toLowerCase().includes(search.trim().toLowerCase()))
    // Escape closes the list, not the panel it may be standing in.
    const onKeyDown = (event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
    }
    return (
        <div className='ux-field ux-many' ref={ref} onKeyDown={onKeyDown}>
            <label htmlFor={id}>{label}</label>
            <button type='button' id={id} className='ux-input' aria-expanded={open} onClick={() => setOpen(!open)}><span>{text}</span><IoChevronForward aria-hidden='true' /></button>
            {open ? (
                <div className='ux-many-list' role='group' aria-label={label}>
                    {options.length > 5 ? <SearchBox label='Search' value={search} onChange={(event) => setSearch(event.target.value)} /> : null}
                    {shown.map(([key, name]) => (
                        <Check key={key} label={name} checked={value.includes(key)} onChange={(event) => onChange(event.target.checked ? [...value, key] : value.filter((held) => held !== key))} />
                    ))}
                    {!shown.length ? <p className='ux-note'>{options.length ? 'No match.' : 'Nothing to choose from.'}</p> : null}
                    {value.length ? <Button small variant='quiet' onClick={() => onChange([])}>Clear</Button> : null}
                </div>
            ) : null}
        </div>
    )
}

export const Notice = ({ tone = '', title, action, children }) => (
    <div className={join('ux-notice', tone && `is-${tone}`)}>
        <div>{title ? <strong>{title}</strong> : null}{children}</div>
        {action}
    </div>
)

export const Empty = ({ title, children }) => <div className='ux-empty'>{title ? <strong>{title}</strong> : null}{children}</div>

/** Grey lines where a list is about to appear. Never show Empty while waiting:
 *  "nothing here" is only true once the answer has arrived. */
export const Loading = ({ label = 'Loading', rows = 3 }) => (
    <div className='ux-loading' role='status'>
        <span className='ux-loading-label'>{label}...</span>
        {Array.from({ length: rows }, (_, i) => <span className='ux-bone' key={i} aria-hidden='true' />)}
    </div>
)

/** One figure that has not arrived yet. */
export const Bone = () => <span className='ux-bone is-figure' aria-label='Loading' role='img' />

export const LoadFailed = ({ children, onRetry }) => (
    <div className='ux-empty' role='alert'>
        <p>{children}</p>
        {onRetry ? <Button small onClick={onRetry}>Try again</Button> : null}
    </div>
)

/**
 * On a phone each row is drawn as a card, and a cell shows its column name
 * only through data-label. Many tables were written before that and set none,
 * which left cards of bare numbers. A table that sets no labels of its own
 * gets them here from its headings. A table that sets any is left alone,
 * since it chose which cells to name. Cells holding a block (a note under a
 * name) are stacked under their label. Headings that are only for screen
 * readers (an actions column) give no label.
 */
const headingText = (th) => [...th.childNodes]
    .filter((node) => !(node.classList && /(^|[-\s])sr(-only)?($|[-\s])/.test(node.className)))
    .map((node) => node.textContent).join('').trim()
const nameCells = (table) => {
    if (!table.dataset.autoLabels && table.querySelector('td[data-label]')) return
    const head = table.tHead?.rows[table.tHead.rows.length - 1]
    if (!head) return
    const names = []
    for (const th of head.cells) {
        const text = headingText(th)
        for (let n = 0; n < (th.colSpan || 1); n += 1) names.push(text)
    }
    table.dataset.autoLabels = 'true'
    for (const body of table.tBodies) {
        for (const row of body.rows) {
            let at = 0
            for (const cell of row.cells) {
                const name = (cell.colSpan || 1) === 1 ? names[at] : ''
                if (name && cell.tagName === 'TD') {
                    cell.setAttribute('data-label', name)
                    // A name with a note under it reads as one block: beside its
                    // label it would be squeezed off the edge of the card.
                    if ([...cell.children].some((child) => /^(DIV|P|UL|OL)$/.test(child.tagName))) cell.classList.add('is-stack')
                } else cell.removeAttribute('data-label')
                at += cell.colSpan || 1
            }
        }
    }
}

/**
 * The room a table is drawn in. Cells keep a comfortable width (kit.css), and
 * when that makes the table wider than its card it scrolls sideways with a
 * bar that is always in view and its first column held in place. Paged puts
 * its rows in one; a table outside Paged goes in one directly.
 *
 * Measured, because only a table that does not fit should have a held column
 * and a stop for the keyboard, and the room is the card's, not the screen's.
 */
export const TableRoom = ({ children }) => {
    const ref = useRef(null)
    const fit = () => {
        const box = ref.current
        if (!box) return
        box.querySelectorAll('table.ux-table').forEach(nameCells)
        const wide = !!box.querySelector('table.ux-table') && box.scrollWidth > box.clientWidth + 1
        box.classList.toggle('is-wide', wide)
        if (wide) box.tabIndex = 0
        else box.removeAttribute('tabindex')
    }
    // After every draw: new rows can be wider than the ones before them.
    useLayoutEffect(fit)
    useEffect(() => {
        if (typeof ResizeObserver === 'undefined') return undefined
        // On the next frame: changing the layout inside the callback makes the
        // browser report a resize loop.
        let frame
        const watcher = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit) })
        watcher.observe(ref.current)
        return () => { cancelAnimationFrame(frame); watcher.disconnect() }
    }, [])
    return <div className='ux-table-room' ref={ref}>{children}</div>
}

/** Page buttons, the range on show and the rows-per-page choice. */
export const Pager = ({ label, page, pages, from, to, total, size, sizes, more, busy, onPage, onSize }) => (
    <nav className='ux-pager' aria-label={`Pages of ${label}`}>
        <span className='ux-pager-range' role='status'>{busy ? 'Loading older rows...' : `${from} to ${to} of ${total}${more ? '+' : ''}`}</span>
        <label className='ux-pager-size'>
            <span>Rows per page</span>
            <select className='ux-input' value={size} onChange={(event) => onSize(Number(event.target.value))}>
                {sizes.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
        </label>
        <div className='ux-pager-pages'>
            <Button small iconOnly aria-label='Previous page' title='Previous page' disabled={page === 1} onClick={() => onPage(page - 1)}><IoChevronBack /></Button>
            {pageNumbers(page, pages).map((n, at) => (n
                ? <button key={n} type='button' className='ux-page' aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n}</button>
                : <span key={`gap-${at}`} className='ux-page-gap' aria-hidden='true'>...</span>))}
            <span className='ux-page-short'>Page {page} of {pages}{more ? '+' : ''}</span>
            <Button small iconOnly aria-label='Next page' title='Next page' disabled={busy || (page === pages && !more)} onClick={() => onPage(page + 1)}><IoChevronForward /></Button>
        </div>
    </nav>
)

/**
 * Any list that can grow, one page at a time. The child draws the rows it is
 * handed; `start` is where they begin in the full list, for pages that edit
 * by position. The page buttons stay away while one page holds everything.
 *
 * resetKey: the search, filter or sort in force. A change goes back to page 1.
 * show: { index } or { find }, a new object each time a row has to be brought
 *   into view, such as one that needs fixing.
 * followNew: for lists that add at the end, open the page a new row lands on.
 * keepAs: a name for this list on its page, so Back finds the same page of rows
 *   (place.js).
 * more/onMore: the server holds older rows; going past the last page gets them.
 */
export const Paged = ({ rows, label, size: firstSize = 20, sizes: extraSizes = [], resetKey = '', show, followNew = false, keepAs = '', more = false, onMore, children }) => {
    const [page, setPage] = useKept(keepAs && `${keepAs}.page`, 1)
    const [size, setSize] = useKept(keepAs && `${keepAs}.size`, firstSize)
    const [busy, setBusy] = useState(false)
    const ref = useRef(null)
    // Changes only: a page of rows found again on Back must not be put to 1.
    const last = useRef({ resetKey, firstSize })
    useEffect(() => { if (last.current.resetKey !== resetKey) { last.current.resetKey = resetKey; setPage(1) } }, [resetKey, setPage])
    // A list that changes its usual size starts again from it. Kept, the old
    // smaller size hid rows and, with them, the buttons that reach them.
    useEffect(() => { if (last.current.firstSize !== firstSize) { last.current.firstSize = firstSize; setSize(firstSize) } }, [firstSize, setSize])
    const before = useRef({ resetKey, count: rows.length })
    const goToRow = (index) => { if (index >= 0) setPage(Math.floor(index / size) + 1) }
    useEffect(() => { if (show) goToRow(show.find ? rows.findIndex(show.find) : show.index) }, [show]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (followNew && before.current.resetKey === resetKey && rows.length === before.current.count + 1) goToRow(rows.length - 1)
        before.current = { resetKey, count: rows.length }
    }, [rows.length, resetKey]) // eslint-disable-line react-hooks/exhaustive-deps
    const view = pageOf(rows, page, size)

    const go = async (next) => {
        if (next > view.pages) {
            setBusy(true)
            const added = await onMore()
            setBusy(false)
            if (!added) return
            // New rows fill up a part-full last page before they start another.
            if (view.rows.length < size) return
        }
        setPage(next)
        // From the foot of a long page, the next one should be read from its top.
        if (ref.current?.getBoundingClientRect().top < 0) ref.current.scrollIntoView({ block: 'start' })
    }

    return (
        <div className='ux-paged' ref={ref}>
            <TableRoom>{children(view.rows, view.start)}</TableRoom>
            {rows.length > firstSize || more ? (
                <Pager
                    label={label}
                    page={view.page}
                    pages={view.pages}
                    from={view.start + 1}
                    to={view.start + view.rows.length}
                    total={rows.length}
                    size={size}
                    sizes={[...new Set([firstSize, 10, 20, 50, 100, ...extraSizes])].sort((a, b) => a - b)}
                    more={more}
                    busy={busy}
                    onPage={go}
                    onSize={(n) => { setSize(n); setPage(Math.floor(view.start / n) + 1) }}
                />
            ) : null}
        </div>
    )
}

/** A saved or just-picked picture. Says which of waiting, missing or broken
 *  applies, so a slow picture is not mistaken for one that was never saved. */
export const Picture = ({ src, alt, empty = 'No image yet', note }) => {
    const [state, setState] = useState('loading')
    const [attempt, setAttempt] = useState(0)
    useEffect(() => { setState('loading'); setAttempt(0) }, [src])
    if (!src) return <div className='ux-picture is-empty'>{empty}</div>
    // A repeat needs a new address, or the browser answers with the failure it kept.
    const address = attempt && /^https?:/.test(src) ? `${src}${src.includes('?') ? '&' : '?'}try=${attempt}` : src
    return (
        <div className='ux-picture'>
            {state === 'loading' ? <span className='ux-bone is-picture' role='img' aria-label={`Loading ${alt}`} /> : null}
            {state === 'failed' ? (
                <span className='ux-picture-failed'>
                    This image could not be loaded.
                    <Button small onClick={() => { setAttempt((n) => n + 1); setState('loading') }}>Try again</Button>
                </span>
            ) : (
                <img key={address} src={address} alt={alt} hidden={state === 'loading'} onLoad={() => setState('ready')} onError={() => setState('failed')} />
            )}
            {note ? <span className='ux-picture-note' role='status'>{note}</span> : null}
        </div>
    )
}

/** items: [{ key, label }]. A phone gets the same choices as a drop-down. */
export const Tabs = ({ label, items, value, onChange }) => {
    const step = (event) => {
        const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
        if (!move) return
        event.preventDefault()
        const at = items.findIndex((item) => item.key === value)
        const next = (at + move + items.length) % items.length
        onChange(items[next].key)
        event.currentTarget.children[next]?.focus()
    }
    return (
        <>
            <div className='ux-tabs' role='tablist' aria-label={label} onKeyDown={step}>
                {items.map((item) => (
                    <button key={item.key} type='button' role='tab' className='ux-tab' aria-selected={item.key === value} tabIndex={item.key === value ? 0 : -1} onClick={() => onChange(item.key)}>{item.label}</button>
                ))}
            </div>
            <div className='ux-tabs-select'>
                <select className='ux-input' aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
                    {items.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                </select>
            </div>
        </>
    )
}

// Keeps the keyboard inside an open panel or dialog, closes it on Escape and
// returns focus to whatever opened it. Key presses bubble through React, so
// with a dialog over a panel only the top one answers Escape, as long as the
// dialog is not rendered as the panel's child.
const useOverlay = (onClose) => {
    const ref = useRef(null)
    useEffect(() => {
        const opener = document.activeElement
        const node = ref.current
        if (node && !node.contains(document.activeElement)) node.focus()
        return () => { if (opener?.isConnected) opener.focus?.() }
    }, [])
    const onKeyDown = (event) => {
        // A dialog with no onClose cannot be put away; Escape leaves it open.
        if (event.key === 'Escape') { event.stopPropagation(); onClose?.(); return }
        if (event.key !== 'Tab' || !ref.current) return
        const stops = [...ref.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
            .filter((el) => !el.disabled && el.tabIndex >= 0 && el.offsetParent !== null)
        if (!stops.length) return
        const first = stops[0]
        const last = stops[stops.length - 1]
        if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    // A click on the dimmed page closes it. Once something was typed inside,
    // the first such click only warns, so a stray click does not throw away a
    // half-filled form; a second one closes it. The press must start on the
    // dimmed page too, so selecting text that ends outside does not close it.
    const typed = useRef(false)
    const pressed = useRef(false)
    const [warn, setWarn] = useState(false)
    const timer = useRef(null)
    useEffect(() => () => clearTimeout(timer.current), [])
    const scrim = {
        onMouseDown: (event) => { pressed.current = event.target === event.currentTarget },
        onClick: (event) => {
            const outside = pressed.current && event.target === event.currentTarget
            pressed.current = false
            if (!outside || !onClose) return
            if (typed.current && !warn) {
                setWarn(true)
                clearTimeout(timer.current)
                timer.current = setTimeout(() => setWarn(false), 5000)
                return
            }
            onClose?.()
        },
    }
    // Ticks, choices among a few, and searches are quick to redo; typed text is not.
    const onEdit = (event) => { if (!['checkbox', 'radio', 'search'].includes(event.target?.type)) typed.current = true }
    return { ref, onKeyDown, scrim, onEdit, warn }
}

const OutsideWarn = ({ show }) => (show
    ? <p className='ux-outside-warn' role='status'>What you typed here is not saved. Click outside again to close without it, or save first.</p>
    : null)

// Drawn on <body>, so no page's scrolling or stacking can clip or cover it.
// Clicking outside closes it (see useOverlay for how typed work is kept).
export const SlideOver = ({ title, subtitle, wide = false, className = '', footer, onClose, children }) => {
    const { ref, onKeyDown, scrim, onEdit, warn } = useOverlay(onClose)
    const id = useId()
    return createPortal(
        <div className={join('ux ux-scrim', className)} {...scrim}>
            <div className={join('ux-panel', wide && 'is-wide')} role='dialog' aria-modal='true' aria-labelledby={id} tabIndex={-1} ref={ref} onKeyDown={onKeyDown} onInput={onEdit} onChange={onEdit}>
                <div className='ux-panel-head'>
                    <div>
                        <h2 className='ux-title' id={id}>{title}</h2>
                        {subtitle ? <p>{subtitle}</p> : null}
                    </div>
                    <Button variant='quiet' iconOnly aria-label='Close' onClick={onClose}><IoClose /></Button>
                </div>
                <OutsideWarn show={warn} />
                <div className='ux-panel-body'>{children}</div>
                {footer ? <div className='ux-panel-foot'>{footer}</div> : null}
            </div>
        </div>,
        document.body,
    )
}

/** A short question over the page. Enter submits it when onSubmit is given. */
/** wide: for a question that comes with a table to look at first. */
export const Dialog = ({ title, footer, wide = false, className = '', onClose, onSubmit, children }) => {
    const { ref, onKeyDown, scrim, onEdit, warn } = useOverlay(onClose)
    const id = useId()
    // The title and the buttons stay in place while a long body scrolls, so
    // closing never needs a scroll to find the button.
    return createPortal(
        <div className='ux ux-dialog-scrim' {...scrim}>
            <form className={join('ux-dialog', wide && 'is-wide', className)} role='dialog' aria-modal='true' aria-labelledby={id} tabIndex={-1} ref={ref} onKeyDown={onKeyDown} onInput={onEdit} onChange={onEdit} onSubmit={(event) => { event.preventDefault(); onSubmit?.() }}>
                <div className='ux-dialog-head'>
                    <h2 className='ux-section' id={id}>{title}</h2>
                    {onClose ? <Button variant='quiet' iconOnly aria-label='Close' onClick={onClose}><IoClose /></Button> : null}
                </div>
                <OutsideWarn show={warn} />
                <div className='ux-dialog-body'>{children}</div>
                {footer ? <div className='ux-dialog-foot'>{footer}</div> : null}
            </form>
        </div>,
        document.body,
    )
}

// A message stays up for at least three seconds. Pages clear theirs on a timer,
// and the timer of an earlier message could remove the next one unread.
const TOAST_MS = 3000
export const Toast = ({ message }) => {
    const [shown, setShown] = useState({ text: '', at: 0 })
    useEffect(() => {
        if (message) { setShown({ text: message, at: Date.now() }); return undefined }
        if (!shown.text) return undefined
        const timer = setTimeout(() => setShown({ text: '', at: 0 }), Math.max(0, TOAST_MS - (Date.now() - shown.at)))
        return () => clearTimeout(timer)
    }, [message, shown.text, shown.at])
    return shown.text ? createPortal(<div className='ux ux-toast' role='status'>{shown.text}</div>, document.body) : null
}

/** Asks for the signed-in person's own password before a guarded change. */
export const ConfirmPassword = ({ message, value, onChange, onCancel, onConfirm }) => (
    <Dialog
        title='Confirm it is you'
        onClose={onCancel}
        onSubmit={() => { if (value) onConfirm(value) }}
        footer={<><Button onClick={onCancel}>Cancel</Button><Button variant='primary' type='submit' disabled={!value}>Confirm</Button></>}
    >
        <p>{message}</p>
        <Field label='Your password'>
            <input type='password' autoComplete='current-password' autoFocus value={value} onChange={(event) => onChange(event.target.value)} />
        </Field>
    </Dialog>
)
