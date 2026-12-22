import React from 'react'
import { Empty, Tag } from '../../Shared/ui/kit'
import './posParts.css'

// What each state is called on a tile, and the tag tone that marks it.
export const TABLE_STATES = {
    free: { label: 'Free', tone: 'good' },
    pay: { label: 'To pay', tone: 'warn' },
    deliver: { label: 'To deliver', tone: 'info' },
    taken: { label: 'In use', tone: 'bad' },
}

/**
 * Tables or tills, each saying what it needs next. The page works out the
 * state (free, pay, deliver, taken) and any filter; this only draws.
 * Delivery can draw its own tables with it too.
 */
const TableBoard = ({ tables, onOpen, money = (v) => v, emptyTitle = 'No tables to show', emptyText = '' }) => (
    tables.length ? (
        <div className='till-tables'>
            {tables.map((t) => {
                const state = TABLE_STATES[t.state] || TABLE_STATES.free
                return (
                    <button key={t.key} type='button' className={`till-table is-${t.state}`} onClick={() => onOpen(t)}>
                        <span className='till-table-head'>
                            <strong>{t.name}</strong>
                            <Tag tone={state.tone}>{state.label}</Tag>
                        </span>
                        {t.state === 'taken' ? <span className='ux-note'>By {t.who || 'someone else'}</span> : null}
                        {t.toPay ? <span className='till-table-amt'>{money(t.toPay)}</span> : null}
                        {t.state === 'pay' && !t.toPay && t.orders ? <span className='ux-note'>{t.orders} {t.orders === 1 ? 'order' : 'orders'} not paid</span> : null}
                        {t.toDeliver ? <span className='ux-note'>{t.toDeliver} {t.toDeliver === 1 ? 'order' : 'orders'} to deliver</span> : null}
                        {t.state !== 'taken' && t.state !== 'free' && (t.who || t.since)
                            ? <span className='ux-note'>{[t.who, t.since ? `since ${t.since}` : ''].filter(Boolean).join(', ')}</span>
                            : null}
                    </button>
                )
            })}
        </div>
    ) : <Empty title={emptyTitle}>{emptyText}</Empty>
)

export default TableBoard
