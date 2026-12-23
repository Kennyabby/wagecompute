import React, { useCallback, useEffect, useRef, useState } from 'react'
import { IoChevronBack, IoChevronForward, IoSearch } from 'react-icons/io5'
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
 * two short rows so the products get the room: search, first letter and the
 * count on one, the categories as a strip that slides sideways (with arrow
 * buttons for a mouse) on the other. Every product has a picture of the same
 * size, and a tap adds one. A barcode scanner works
 * without the search box having focus, so no on-screen keyboard opens.
 */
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
    // The arrows show only when there is more of the strip that way.
    const strip = useRef(null)
    const [ends, setEnds] = useState({ back: false, more: false })
    const measure = useCallback(() => {
        const el = strip.current
        if (!el) return
        const back = el.scrollLeft > 2
        const more = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
        setEnds((was) => (was.back === back && was.more === more ? was : { back, more }))
    }, [])
    useEffect(() => {
        measure()
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
    }, [measure, cats.length])
    const slide = (way) => strip.current?.scrollBy({ left: way * Math.max(160, (strip.current.clientWidth || 300) * 0.7), behavior: 'smooth' })
    return (
        <div className='till-picker'>
            <div className='till-picker-top'>
                <div className='ux-search till-search'>
                    <IoSearch aria-hidden='true' />
                    <input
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
                            if (e.key === 'Escape') onSearch('')
                        }}
                    />
                </div>
                <select
                    className={letter ? 'ux-input till-letter is-on' : 'ux-input till-letter'}
                    aria-label='First letter of the name'
                    title='First letter of the name'
                    value={letter || ''}
                    onChange={(e) => onLetter(e.target.value || null)}
                >
                    <option value=''>A to Z</option>
                    {LETTERS.map((l) => (
                        <option key={l} value={l} disabled={lettersWith && !lettersWith.has(l) && letter !== l}>{l}</option>
                    ))}
                </select>
                <span className='ux-count' role='status'>{products.length} {products.length === 1 ? 'product' : 'products'}</span>
            </div>
            <div className='till-strip-room'>
                {ends.back ? <button type='button' className='till-strip-arrow is-back' aria-label='Earlier categories' onClick={() => slide(-1)}><IoChevronBack /></button> : null}
                <div className='till-strip' role='group' aria-label='Category' ref={strip} onScroll={measure}>
                    {cats.map((c) => {
                        const on = (category || '') === c.code
                        return <button key={c.code || 'all'} type='button' className='till-chip' aria-pressed={on} onClick={() => onCategory(c.code || null)}>{c.name}</button>
                    })}
                </div>
                {ends.more ? <button type='button' className='till-strip-arrow is-more' aria-label='More categories' onClick={() => slide(1)}><IoChevronForward /></button> : null}
            </div>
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
