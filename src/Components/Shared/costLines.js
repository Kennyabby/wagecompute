import { useContext, useEffect, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Field } from './ui/kit'
import './modulePage.css'

// Cost lines (projects, funds, classes and so on) on the forms of every other
// module. A record holds a list of ids, at most one of each type. A workspace
// without the module gets no picker and sends nothing, so its forms stay as
// they were. The server checks every id again.

const EMPTY = { types: [], lines: [] }

export const useCostLines = () => {
    const { fetchServer, server, enabledModules } = useContext(ContextProvider) || {}
    const has = (enabledModules || []).includes('cost-lines')
    const [data, setData] = useState(EMPTY)
    const [failed, setFailed] = useState(false)
    const [turn, setTurn] = useState(0)
    useEffect(() => {
        if (!has || !fetchServer) return undefined
        let live = true
        setFailed(false)
        Promise.resolve(fetchServer('POST', {}, 'costLines/pick', server)).then((resp) => {
            if (!live) return
            if (resp?.ok && Array.isArray(resp.types)) setData({ types: resp.types, lines: resp.lines || [] })
            else setFailed(true)
        }).catch(() => { if (live) setFailed(true) })
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [has, turn])
    return useMemo(() => {
        const byId = new Map(data.lines.map((l) => [l._id, l]))
        const typeOf = new Map(data.types.map((t) => [t._id, t.name]))
        const nameOf = (id) => { const l = byId.get(id); return l ? `${l.name}${l.code ? ` (${l.code})` : ''}` : 'A cost line' }
        return {
            on: has && (failed || data.types.length > 0), failed, retry: () => setTurn((n) => n + 1), ...data, byId, nameOf,
            /** What a record is tagged with, in words. '' for none, or without the module. */
            words: (ids) => (has && Array.isArray(ids) ? ids.map((id) => { const l = byId.get(id); return `${typeOf.get(l?.typeId) ? `${typeOf.get(l.typeId)}: ` : ''}${nameOf(id)}` }).join(', ') : ''),
        }
    }, [has, failed, data])
}

/** Whether a type has to be chosen, as far as the form can tell. */
const needs = (type, account) => (type.requiredOn === 'accounts' ? (account ? type.accounts.includes(Number(account)) : null) : type.requiredOn === 'expenses' ? null : false)

/**
 * One drop-down for each type. `cell` leaves the labels to screen readers,
 * for a line in a table; `label` then says which line. `account` is the
 * account the money goes to, where the form shows one.
 */
export const CostLinePicker = ({ costs, value = [], onChange, disabled = false, cell = false, label = '', account = '' }) => {
    if (!costs?.on) return null
    if (costs.failed) return <span className='ux-note'>Cost lines did not load. <Button small variant='quiet' onClick={costs.retry}>Try again</Button></span>
    const ids = Array.isArray(value) ? value : []
    const controls = costs.types.map((type) => {
        const own = costs.lines.filter((l) => l.typeId === type._id)
        const chosen = ids.find((id) => own.some((l) => l._id === id)) || ''
        const needed = needs(type, account)
        const select = (
            <select
                key={type._id} value={chosen} disabled={disabled} className={cell ? 'ux-input mp-tag' : undefined}
                {...(cell ? { 'aria-label': `${type.name}${label ? `, ${label}` : ''}` } : {})}
                onChange={(e) => onChange([...ids.filter((id) => id !== chosen), ...(e.target.value ? [e.target.value] : [])])}
            >
                <option value=''>{cell ? `No ${type.name.toLowerCase()}` : 'None'}</option>
                {own.filter((l) => l.status !== 'closed' || l._id === chosen).map((l) => <option key={l._id} value={l._id}>{costs.nameOf(l._id)}{l.status === 'closed' ? ', closed' : ''}</option>)}
            </select>
        )
        return cell ? select : <Field key={type._id} label={type.name} hint={needed ? 'Needed on this account.' : needed === null ? (type.requiredOn === 'expenses' ? 'Needed on every cost.' : 'Needed on some accounts.') : undefined}>{select}</Field>
    })
    return cell ? <div className='mp-tags'>{controls}</div> : <>{controls}</>
}

/** The same picker with a heading, for a form that has one set for the whole record. */
export const CostLineFields = ({ note, ...picker }) => (picker.costs?.on ? (
    <fieldset className='mp-box'>
        <legend>Cost lines</legend>
        {note ? <p className='ux-note'>{note}</p> : null}
        <div className='ux-grid'><CostLinePicker {...picker} /></div>
    </fieldset>
) : null)

/** What a saved record is tagged with, for a panel. */
export const CostLineWords = ({ ids }) => {
    const costs = useCostLines()
    return <>{costs.words(ids) || '-'}</>
}
