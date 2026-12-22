import React, { useEffect } from 'react'
import { Button, Dialog } from '../../Shared/ui/kit'
import './posParts.css'

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '.']

/**
 * A number pad for quantities, in the kit's dialog. A keyboard or a
 * scanner's keypad types into it too.
 */
const QtyPad = ({ title, note, value, onChange, onEnter, onClose, enterLabel = 'Enter', allowDot = true }) => {
    const press = (key) => {
        if (key === 'C') return onChange('')
        if (key === '.') return allowDot && !String(value).includes('.') ? onChange(`${value || '0'}.`) : undefined
        return onChange(`${value || ''}${key}`)
    }
    useEffect(() => {
        const onKey = (e) => {
            // preventDefault here also stops Enter from pressing whichever
            // key button has focus, so Enter always means Set.
            if (/^[0-9]$/.test(e.key) || e.key === '.') { e.preventDefault(); press(e.key) }
            else if (e.key === 'Backspace') { e.preventDefault(); onChange(String(value || '').slice(0, -1)) }
            else if (e.key === 'Enter') { e.preventDefault(); if (value) onEnter() }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })
    return (
        <Dialog
            title={title}
            onClose={onClose}
            footer={(
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={!value} onClick={onEnter}>{enterLabel}</Button>
                </>
            )}
        >
            {note ? <p className='ux-note'>{note}</p> : null}
            <div className='till-pad-show' aria-live='polite'>{value || '0'}</div>
            <div className='till-pad-keys'>
                {KEYS.map((key) => (
                    <Button key={key} className={key === 'C' ? 'till-pad-clear' : ''} disabled={key === '.' && !allowDot} onClick={() => press(key)} aria-label={key === 'C' ? 'Clear' : key}>{key}</Button>
                ))}
            </div>
        </Dialog>
    )
}

export default QtyPad
