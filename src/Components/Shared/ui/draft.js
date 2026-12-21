import { useEffect, useRef, useState } from 'react'
import { Button } from './kit'

/** Filters picked in a list's toolbar are held here until Apply filters is
 *  pressed. Changing a date one field at a time used to refilter (and on some
 *  pages refetch) after every click, and halfway through a change the list
 *  showed a range nobody asked for.
 *
 *  `applied` is what the list is showing. When the page changes it from
 *  elsewhere (a figure card opening "waiting" requests, Back restoring a
 *  place), the draft follows it. */
export const useDraft = (applied) => {
    const key = JSON.stringify(applied)
    const [draft, setDraft] = useState(applied)
    const seen = useRef(key)
    useEffect(() => {
        if (seen.current === key) return
        seen.current = key
        setDraft(JSON.parse(key))
    }, [key])
    return {
        draft,
        set: (name, value) => setDraft((was) => ({ ...was, [name]: value })),
        changed: JSON.stringify(draft) !== key,
        reset: () => setDraft(JSON.parse(key)),
    }
}

/** Apply filters and Clear filters, for the end of a toolbar. Clear shows
 *  only when something is narrowing the list. */
export const ApplyFilters = ({ changed, busy = false, onApply, clearable = false, onClear }) => (
    <>
        <Button variant='primary' disabled={!changed || busy} onClick={onApply}>{busy ? 'Loading...' : 'Apply filters'}</Button>
        {clearable ? <Button variant='quiet' onClick={onClear}>Clear filters</Button> : null}
        {changed && !busy ? <span className='ux-pending' role='status'>Not applied yet</span> : null}
    </>
)

/** Runs a filter change and, when it reaches back before the records the
 *  page holds, waits for the older records to load. */
export const useApplying = () => {
    const [busy, setBusy] = useState(false)
    const run = async (work) => {
        setBusy(true)
        try { await work() } finally { setBusy(false) }
    }
    return [busy, run]
}
