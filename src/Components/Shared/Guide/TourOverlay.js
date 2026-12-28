// One tour on screen: the page dimmed except the part being described, and a
// card beside it with Back, Next and Skip. Arrow keys move through the steps
// and Escape skips. Clicks on the dimmed page do nothing, so a stray click
// cannot change something halfway through the explanation.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { findTarget } from './tours'

const PAD = 6
const GAP = 14
const CARD_W = 360

// Where the card goes, never over the part it describes: under it if it
// fits, else above, else beside it (right, then left). A card with a long
// list of steps often fits none of those next to a part in the middle of
// the screen, so it then takes whichever corner leaves the part uncovered.
const place = (rect, cardH) => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    // On a phone the card spans the width, at the edge away from the part.
    if (vw < 640) return { mode: rect && rect.top + rect.height / 2 > vh / 2 ? 'dock-top' : 'dock' }
    if (!rect) return { mode: 'center' }
    const width = Math.min(CARD_W, vw - 24)
    const spot = { top: rect.top - PAD, bottom: rect.bottom + PAD, left: rect.left - PAD, right: rect.right + PAD }
    if (rect.height <= vh * 0.6) {
        const left = Math.max(12, Math.min(rect.left, vw - width - 12))
        if (spot.bottom + GAP + cardH < vh - 12) return { mode: 'at', top: spot.bottom + GAP, left, width }
        if (spot.top - GAP - cardH > 12) return { mode: 'at', top: spot.top - GAP - cardH, left, width }
    }
    const top = Math.max(12, Math.min(rect.top, vh - cardH - 12))
    if (spot.right + GAP + width < vw - 12) return { mode: 'at', top, left: spot.right + GAP, width }
    if (spot.left - GAP - width > 12) return { mode: 'at', top, left: spot.left - GAP - width, width }
    // Last resort: the corner whose card overlaps the part least.
    const h = Math.min(cardH, vh - 24)
    const corners = [
        { top: vh - 12 - h, left: vw - 12 - width },
        { top: vh - 12 - h, left: 12 },
        { top: 12, left: vw - 12 - width },
        { top: 12, left: 12 },
    ]
    const overlap = (c) => Math.max(0, Math.min(c.left + width, spot.right) - Math.max(c.left, spot.left))
        * Math.max(0, Math.min(c.top + h, spot.bottom) - Math.max(c.top, spot.top))
    const best = corners.reduce((a, b) => (overlap(b) < overlap(a) ? b : a))
    return { mode: 'at', top: best.top, left: best.left, width }
}

const TourOverlay = ({ title, steps, index, busy, onIndex, onDone, onSkip, onAsk }) => {
    const step = steps[index]
    const last = index === steps.length - 1
    const [rect, setRect] = useState(null)
    const [cardH, setCardH] = useState(220)
    const card = useRef(null)
    const next = useRef(null)
    const shown = useRef(null)

    // Bring the part into view once per step, then follow it while the page
    // moves (a late-loading list, a resize, the inner scroller).
    useLayoutEffect(() => {
        let el = step.target ? findTarget(step.target) : null
        if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' })
        let frame
        let tick = 0
        const follow = () => {
            // Finding a part by its label walks the page, so it is done again
            // only when React has replaced the element, and then twice a second.
            tick += 1
            if (step.target && (!el || !el.isConnected) && tick % 30 === 0) el = findTarget(step.target)
            const now = el && el.isConnected ? el : null
            const r = now ? now.getBoundingClientRect() : null
            // Compared here against what was last drawn, not inside a setRect
            // updater: React can replay a pending updater against older state
            // while the card height update renders, which handed back a new
            // object every time and looped the two effects.
            const prev = shown.current
            const same = r ? !!prev && Math.abs(prev.top - r.top) < 0.5 && Math.abs(prev.left - r.left) < 0.5 && Math.abs(prev.width - r.width) < 0.5 && Math.abs(prev.height - r.height) < 0.5 : !prev
            if (!same) {
                shown.current = r ? { top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom } : null
                setRect(shown.current)
            }
            frame = requestAnimationFrame(follow)
        }
        follow()
        return () => cancelAnimationFrame(frame)
    }, [step])

    useLayoutEffect(() => {
        const height = card.current ? card.current.offsetHeight : 0
        if (height && Math.abs(height - cardH) > 1) setCardH(height)
    }, [step, rect, cardH])

    useEffect(() => { next.current?.focus() }, [index])

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); onSkip() }
            else if (busy) return
            else if (event.key === 'ArrowRight') { event.preventDefault(); last ? onDone() : onIndex(index + 1) }
            else if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); onIndex(index - 1) }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [busy, index, last, onDone, onIndex, onSkip])

    const spot = place(rect, cardH)
    const cardStyle = spot.mode === 'at' ? { top: spot.top, left: spot.left, width: spot.width } : undefined

    return createPortal(
        <div className='ux guide-tour' role='presentation'>
            {rect ? (
                <div
                    className='guide-spot'
                    style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
                    aria-hidden='true'
                />
            ) : <div className='guide-dim' aria-hidden='true' />}
            <div
                ref={card}
                className={`guide-card is-${spot.mode}`}
                style={cardStyle}
                role='dialog'
                aria-modal='true'
                aria-labelledby='guide-step-title'
                aria-describedby='guide-step-body'
            >
                <div className='guide-card-top'>
                    <span className='guide-card-area'>{title} tour</span>
                    {/* The section, not a step count: steps this person cannot see
                        are passed over as the tour reaches them, so a count would
                        jump. The bar still shows how far through it is. */}
                    {step.section && <span className='guide-card-count'>{step.section}</span>}
                </div>
                <div className='guide-bar' aria-hidden='true'><span style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
                <h2 id='guide-step-title' aria-live='polite'>{step.title}</h2>
                <div id='guide-step-body' className='guide-card-body'>
                    {String(step.body).split('\n').filter(Boolean).map((line) => <p key={line}>{line}</p>)}
                </div>
                <div className='guide-card-actions'>
                    <button type='button' className='guide-link' onClick={onSkip}>Skip tour</button>
                    <button type='button' className='guide-link' onClick={() => onAsk(step)}>Ask about this</button>
                    <span className='guide-push' />
                    {index > 0 && <button type='button' className='ux-btn is-small' disabled={busy} onClick={() => onIndex(index - 1)}>Back</button>}
                    <button ref={next} type='button' className='ux-btn is-primary is-small' disabled={busy} onClick={() => (last ? onDone() : onIndex(index + 1))}>
                        {busy ? 'Opening...' : last ? 'Finish tour' : 'Next'}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    )
}

export default TourOverlay
