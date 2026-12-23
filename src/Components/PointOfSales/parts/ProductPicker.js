import React, { useCallback, useEffect, useRef, useState } from 'react'
import { IoChevronBack, IoChevronForward, IoClose, IoSearch } from 'react-icons/io5'
import { Empty, Tag } from '../../Shared/ui/kit'
import './posParts.css'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

// A soft colour per product, picked from its name, so placeholder pictures
// tell products apart at a glance without anyone choosing colours.
const TINTS = ['#e7f1ea', '#eaf0f8', '#f6efe3', '#f1ebf6', '#e9f4f4', '#f7ecec', '#eef2e4']
const tintOf = (text) => TINTS[[...String(text || '')].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TINTS.length]
const initialsOf = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase()

// Keys from a scanner arrive far faster than anyone types.
const SCAN_GAP_MS = 60

/**
 * The product side of the order screen, made for touch. The filters take
 * two short rows so the products get the room: a Search button, the first
 * letters and the count on one, the categories on the other, each strip
 * sliding sideways with arrow buttons for a mouse. Every product has a picture of the same
 * size, and a tap adds one. A barcode scanner works
 * without the search box having focus, so no on-screen keyboard opens.
 */
/**
 * A row of buttons that slides sideways with a finger. There is no
 * scrollbar; arrow buttons show at an end that has more, for a mouse.
 */
const Strip = ({ label, back, more, className = '', children }) => {
    const ref = useRef(null)
    const [ends, setEnds] = useState({ back: false, more: false })
    const measure = useCallback(() => {
        const el = ref.current
        if (!el) return
        const b = el.scrollLeft > 2
        const m = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
        setEnds((was) => (was.back === b && was.more === m ? was : { back: b, more: m }))
    }, [])
    useEffect(() => {
        measure()
        const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
        if (watch && ref.current) watch.observe(ref.current)
        window.addEventListener('resize', measure)
        return () => { watch?.disconnect(); window.removeEventListener('resize', measure) }
    }, [measure])
    const slide = (way) => ref.current?.scrollBy({ left: way * Math.max(160, (ref.current.clientWidth || 300) * 0.7), behavior: 'smooth' })
    return (
        <div className={`till-strip-room ${className}`.trim()}>
            {ends.back ? <button type='button' className='till-strip-arrow' aria-label={back} onClick={() => slide(-1)}><IoChevronBack /></button> : null}
            <div className='till-strip' role='group' aria-label={label} ref={ref} onScroll={measure}>{children}</div>
            {ends.more ? <button type='button' className='till-strip-arrow' aria-label={more} onClick={() => slide(1)}><IoChevronForward /></button> : null}
        </div>
    )
}

const ProductPicker = ({
    products, categories = [], category, onCategory, letter, onLetter, lettersWith, search, onSearch, onScan,
    priceOf, imageOf, stockOf, onPick, disabled = false, money = (v) => v, extraCategories = [],
}) => {
    const scan = useRef({ text: '', at: 0 })
    useEffect(() => {
        if (disabled) return undefined
        const onKey = (e) => {
            const at = document.activeElement
            // Typing in a field is that field's business.
            if (at && ['INPUT', 'SELECT', 'TEXTAREA'].includes(at.tagName)) return
            if (e.ctrlKey || e.altKey || e.metaKey) return
            const now = Date.now()
            if (now - scan.current.at > SCAN_GAP_MS * 3) scan.current.text = ''
            scan.current.at = now
            if (e.key === 'Enter') {
                const code = scan.current.text
                scan.current.text = ''
                if (code.length >= 3) { e.preventDefault(); onScan?.(code) }
                return
            }
            if (e.key.length === 1) scan.current.text += e.key
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [disabled, onScan])
    const cats = [{ code: '', name: 'All' }, ...extraCategories, ...categories]
    // Search opens from a button, so the letters get its row. A scanner
    // works with the box closed; typed text keeps it open.
    const [searching, setSearching] = useState(!!search)
    const box = useRef(null)
    useEffect(() => { if (searching) box.current?.focus() }, [searching])
    const closeSearch = () => { onSearch(''); setSearching(false) }
    return (
        <div className='till-picker'>
            <div className='till-picker-top'>
                {searching || search ? (
                    <div className='ux-search till-search'>
                        <IoSearch aria-hidden='true' />
                        <input
                            ref={box}
                            type='search'
                            className='ux-input'
                            placeholder='Search or scan'
                            aria-label='Search by name, ID or barcode'
                            value={search}
                            onChange={(e) => onSearch(e.target.value)}
                            onKeyDown={(e) => {
                                // While the quantity pad is open its own Enter must not also scan.
                                if (disabled) return
                                if (e.key === 'Enter') { e.preventDefault(); onScan?.(search) }
                                if (e.key === 'Escape') closeSearch()
                            }}
                        />
                        <button type='button' className='till-search-close' aria-label='Close search' onClick={closeSearch}><IoClose /></button>
                    </div>
                ) : (
                    <>
                        <button type='button' className='till-search-open' onClick={() => setSearching(true)} title='Search by name, ID or barcode. A scanner works without opening it.'><IoSearch aria-hidden='true' /> Search</button>
                        <Strip label='First letter' back='Earlier letters' more='More letters' className='is-letters'>
                            <button type='button' className='till-chip' aria-pressed={!letter} onClick={() => onLetter(null)}>A to Z</button>
                            {LETTERS.map((l) => (
                                <button key={l} type='button' className='till-chip is-letter' aria-pressed={letter === l}
                                    disabled={lettersWith && !lettersWith.has(l) && letter !== l} onClick={() => onLetter(letter === l ? null : l)}>{l}</button>
                            ))}
                        </Strip>
                    </>
                )}
                <span className='ux-count' role='status'>{products.length} {products.length === 1 ? 'product' : 'products'}</span>
            </div>
            <Strip label='Category' back='Earlier categories' more='More categories'>
                {cats.map((c) => {
                    const on = (category || '') === c.code
                    return <button key={c.code || 'all'} type='button' className='till-chip' aria-pressed={on} onClick={() => onCategory(c.code || null)}>{c.name}</button>
                })}
            </Strip>
            {products.length ? (
                <div className='till-products'>
                    {products.map((p) => {
                        const left = stockOf ? stockOf(p) : null
                        const out = left !== null && left <= 0
                        const src = imageOf ? imageOf(p) : ''
                        return (
                            <button
                                key={p.i_d}
                                type='button'
                                className={out ? 'till-product is-out' : 'till-product'}
                                disabled={disabled}
                                onClick={() => onPick(p)}
                                title={`Add ${p.name} (${p.i_d})`}
                            >
                                <span className='till-thumb' aria-hidden='true' style={src ? undefined : { background: tintOf(p.name) }}>
                                    {src ? <img src={src} alt='' loading='lazy' /> : <b>{initialsOf(p.name)}</b>}
                                    {left !== null ? <span className='till-stock'><Tag tone={out ? 'bad' : ''}>{out ? 'None left' : `${left.toLocaleString(undefined, { maximumFractionDigits: 2 })} left`}</Tag></span> : null}
                                </span>
                                <strong>{p.name}</strong>
                                <span className='till-price'>{money(priceOf(p))}</span>
                            </button>
                        )
                    })}
                </div>
            ) : <Empty title='No products match'>Pick another category or letter, or clear the search.</Empty>}
        </div>
    )
}

export default ProductPicker
