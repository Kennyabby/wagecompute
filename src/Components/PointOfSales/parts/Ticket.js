import React from 'react'
import { IoAdd, IoClose, IoRemove } from 'react-icons/io5'
import { Button, Empty } from '../../Shared/ui/kit'
import './posParts.css'

const qty = (v) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })

/**
 * The order being built or looked at. Lines scroll; the total and the
 * buttons stay at the foot, so the main button never moves as the order
 * grows. Whether a line may go up, down or away is the page's call.
 */
const Ticket = ({ items, priceOf, money = (v) => v, total, canAdd = false, mayLower = () => false, onStep, onType, onRemove, empty = 'Tap a product to add it.', children }) => (
    <div className='till-ticket'>
        <div className='till-lines'>
            {items.length ? items.map((item) => {
                const lower = mayLower(item)
                const delivered = Number(item.deliveredQuantity || 0)
                return (
                    <div key={item.i_d} className='till-line'>
                        <div className='till-line-name'>
                            <strong>{item.name}</strong>
                            <span className='ux-note'>{money(priceOf(item))} each{delivered > 0 ? `, ${qty(delivered)} delivered` : ''}</span>
                        </div>
                        {canAdd ? (
                            <div className='till-step' role='group' aria-label={`Quantity of ${item.name}`}>
                                <Button small iconOnly aria-label={`One less ${item.name}`} title={lower ? 'One less' : 'Lowering a placed order needs the Remove POS items permission'} disabled={!lower} onClick={() => onStep(item, -1)}><IoRemove /></Button>
                                <button type='button' className='till-qty' aria-label={`Type a quantity for ${item.name}`} title='Type a quantity' onClick={() => onType(item)}>{qty(item.quantity)}</button>
                                <Button small iconOnly aria-label={`One more ${item.name}`} title='One more' onClick={() => onStep(item, 1)}><IoAdd /></Button>
                            </div>
                        ) : <span className='till-qty is-fixed'>x {qty(item.quantity)}</span>}
                        <span className='till-line-total'>{money(priceOf(item) * Number(item.quantity || 0))}</span>
                        {canAdd
                            ? <Button small iconOnly variant='quiet' aria-label={`Remove ${item.name}`} title={lower ? 'Remove from the order' : 'Removing from a placed order needs the Remove POS items permission'} disabled={!lower} onClick={() => onRemove(item)}><IoClose /></Button>
                            : null}
                    </div>
                )
            }) : <Empty title='Nothing on this order yet'>{empty}</Empty>}
        </div>
        <div className='till-foot'>
            <div className='till-total'><span>Total</span><strong>{money(total)}</strong></div>
            {children}
        </div>
    </div>
)

export default Ticket
