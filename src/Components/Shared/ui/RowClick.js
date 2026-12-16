import { useEffect } from 'react'

// Every list opens its records through a name button in the row. Mounted once,
// this lets a click anywhere on the row press that button, so no list has to
// wire its own row handler and the button still works for the keyboard.
// A row can name its main button with data-row-open; otherwise the first
// .ux-row-button in the row is used. Rows marked is-link already handle their
// own clicks and are left alone.
const OWN_CLICK = 'a, button, input, select, textarea, label, summary, [role="button"], [contenteditable="true"], [data-no-row-click]'

const RowClick = () => {
    useEffect(() => {
        const onClick = (event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const target = event.target
            if (!(target instanceof Element) || target.closest(OWN_CLICK)) return
            const row = target.closest('table.ux-table tbody tr')
            if (!row || row.classList.contains('is-link')) return
            // Someone dragging across a cell to copy its text is not asking to open it.
            if (String(window.getSelection?.() || '').trim()) return
            const open = row.querySelector('[data-row-open]') || row.querySelector('.ux-row-button')
            if (!open || open.disabled || open.closest('tr') !== row) return
            open.click()
        }
        document.addEventListener('click', onClick)
        return () => document.removeEventListener('click', onClick)
    }, [])
    return null
}

export default RowClick
