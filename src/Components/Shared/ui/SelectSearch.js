import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IoSearch } from 'react-icons/io5'
import './SelectSearch.css'

// Mounted once for the whole app. Opening any single-choice <select> shows
// this list instead of the browser's, with a search box once there are more
// than a few options. The page's own <select> stays in place and keeps its
// look; a choice sets its value and fires a real change event, so every
// page's onChange runs as before, with event.target being the select.
// A select with data-plain, multiple, a size above 1, or disabled is left alone.

const SEARCH_FROM = 6

const usable = (el) => el instanceof HTMLSelectElement && !el.multiple && !(el.size > 1) && !el.disabled && !el.hasAttribute('data-plain')

const optionsOf = (select) => {
    const list = []
    ;[...select.children].forEach((child) => {
        if (child instanceof HTMLOptGroupElement) {
            list.push({ group: child.label })
            ;[...child.children].forEach((o) => list.push({ value: o.value, label: o.text, disabled: o.disabled || child.disabled, index: o.index }))
        } else if (child instanceof HTMLOptionElement) {
            list.push({ value: child.value, label: child.text, disabled: child.disabled, index: child.index })
        }
    })
    return list
}

const choose = (select, index) => {
    if (select.selectedIndex === index) return
    select.selectedIndex = index
    // Bubbling change and input, as the browser sends them, reach React's
    // listener at the root.
    select.dispatchEvent(new Event('input', { bubbles: true }))
    select.dispatchEvent(new Event('change', { bubbles: true }))
}

const SelectSearch = () => {
    const [open, setOpen] = useState(null)
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const [place, setPlace] = useState(null)
    const box = useRef(null)
    const listRef = useRef(null)
    const searchRef = useRef(null)

    const close = useCallback((refocus = true) => {
        setOpen((was) => {
            if (was && refocus && was.select.isConnected) was.select.focus({ preventScroll: true })
            return null
        })
        setQuery('')
    }, [])

    const show = useCallback((select) => {
        const options = optionsOf(select)
        if (!options.some((o) => !o.group)) return
        setQuery('')
        const at = options.filter((o) => !o.group).findIndex((o) => o.index === select.selectedIndex)
        setActive(Math.max(0, at))
        setOpen({ select, options, search: options.filter((o) => !o.group).length >= SEARCH_FROM })
    }, [])

    // Every select on every page, through one listener.
    useEffect(() => {
        const down = (event) => {
            const select = event.target
            if (!usable(select) || event.button > 0) return
            event.preventDefault()
            select.focus({ preventScroll: true })
            if (open?.select === select) { close(); return }
            show(select)
        }
        const key = (event) => {
            const select = event.target
            if (!usable(select)) return
            const opener = event.key === 'Enter' || event.key === ' ' || event.key === 'F4' || (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp'))
            if (!opener) return
            event.preventDefault()
            event.stopPropagation()
            show(select)
        }
        document.addEventListener('mousedown', down, true)
        document.addEventListener('keydown', key, true)
        return () => {
            document.removeEventListener('mousedown', down, true)
            document.removeEventListener('keydown', key, true)
        }
    }, [open, show, close])

    // Placed under the select, or above it when there is no room below.
    useLayoutEffect(() => {
        if (!open) { setPlace(null); return }
        const r = open.select.getBoundingClientRect()
        const width = Math.min(Math.max(r.width, 240), window.innerWidth - 16)
        const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8)
        const below = window.innerHeight - r.bottom - 8
        const above = r.top - 8
        const up = below < 240 && above > below
        setPlace({ left, width, ...(up ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(380, above) } : { top: r.bottom + 4, maxHeight: Math.min(380, below) }) })
    }, [open])

    useEffect(() => {
        if (!open) return undefined
        const away = (event) => { if (!box.current?.contains(event.target) && event.target !== open.select) close(false) }
        // The page moving under the list would leave it pointing at nothing.
        const moved = (event) => { if (!box.current?.contains(event.target)) close(false) }
        const resized = () => close(false)
        document.addEventListener('mousedown', away, true)
        document.addEventListener('scroll', moved, true)
        window.addEventListener('resize', resized)
        return () => {
            document.removeEventListener('mousedown', away, true)
            document.removeEventListener('scroll', moved, true)
            window.removeEventListener('resize', resized)
        }
    }, [open, close])

    useEffect(() => { if (open) (searchRef.current || listRef.current)?.focus({ preventScroll: true }) }, [open])

    const needle = query.trim().toLowerCase()
    // A group heading shows only above an option that matches.
    const shown = []
    if (open) {
        let heading = null
        open.options.forEach((o) => {
            if (o.group) { heading = o; return }
            if (needle && !o.label.toLowerCase().includes(needle) && !String(o.value).toLowerCase().includes(needle)) return
            if (heading) { shown.push(heading); heading = null }
            shown.push(o)
        })
    }
    const picks = shown.filter((o) => !o.group)

    useEffect(() => { setActive(0) }, [needle])
    useEffect(() => {
        listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
    }, [active, open])

    const pick = (option) => {
        if (!option || option.disabled || !open) return
        const { select } = open
        close()
        choose(select, option.index)
    }
    const onKeyDown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
        if (event.key === 'Tab') { close(false); return }
        if (event.key === 'ArrowDown') { event.preventDefault(); setActive((a) => Math.min(picks.length - 1, a + 1)); return }
        if (event.key === 'ArrowUp') { event.preventDefault(); setActive((a) => Math.max(0, a - 1)); return }
        if (event.key === 'Home' && !open.search) { event.preventDefault(); setActive(0); return }
        if (event.key === 'End' && !open.search) { event.preventDefault(); setActive(picks.length - 1); return }
        if (event.key === 'Enter') { event.preventDefault(); pick(picks[active]) }
    }

    if (!open || !place) return null
    const label = open.select.getAttribute('aria-label') || open.select.labels?.[0]?.textContent || 'Options'
    const current = open.select.selectedIndex
    let n = -1
    return createPortal(
        <div className='ss-box' ref={box} style={place} onKeyDown={onKeyDown} role='dialog' aria-label={label}>
            {open.search ? (
                <label className='ss-search'>
                    <IoSearch aria-hidden='true' />
                    <input ref={searchRef} type='search' value={query} placeholder='Type to search' aria-label={`Search ${label}`} onChange={(event) => setQuery(event.target.value)} />
                </label>
            ) : null}
            <ul className='ss-list' role='listbox' aria-label={label} tabIndex={-1} ref={listRef}>
                {shown.map((o, i) => {
                    if (o.group) return <li key={`g${i}`} className='ss-group' role='presentation'>{o.group}</li>
                    n += 1
                    const mine = n
                    return (
                        <li
                            key={`${o.index}`}
                            role='option'
                            aria-selected={o.index === current}
                            aria-disabled={o.disabled || undefined}
                            data-active={mine === active}
                            className={['ss-option', o.index === current && 'is-current', mine === active && 'is-active', o.disabled && 'is-disabled'].filter(Boolean).join(' ')}
                            onMouseEnter={() => setActive(mine)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => pick(o)}
                        >
                            {o.label || ' '}
                        </li>
                    )
                })}
                {!picks.length ? <li className='ss-none' role='presentation'>No match for "{query.trim()}".</li> : null}
            </ul>
        </div>,
        document.body,
    )
}

export default SelectSearch
