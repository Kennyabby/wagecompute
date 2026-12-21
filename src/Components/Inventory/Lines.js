import { IoAdd, IoClose } from 'react-icons/io5'
import { Button, TableRoom } from '../Shared/ui/kit'
import { nameOf, qty } from './inventoryFields'
import { twoDp } from '../../Resources/twoDp'

export const emptyLine = () => ({ productId: '', quantity: '', location: '' })

/**
 * Product lines, one row each, so many fit on screen. extra: columns shown
 * after the quantity, as [{ key, label, render(line, index) }].
 */
const Lines = ({ lines, products, onChange, places, placeLabel = 'Place', stockAt, unitOf, extra = [], quantityLabel = 'Quantity', addLabel = 'Add a line', max = 300 }) => {
    const set = (index, name, value) => onChange(lines.map((line, i) => (i === index ? { ...line, [name]: value } : line)))
    const taken = new Set(lines.map((l) => l.productId).filter(Boolean))
    return (
        <>
            <TableRoom>
                <table className='ux-table inv-grid'>
                    <thead>
                        <tr>
                            <th className='inv-n'>#</th>
                            <th>Product</th>
                            {places ? <th>{placeLabel}</th> : null}
                            {stockAt ? <th className='is-number'>On hand</th> : null}
                            <th className='is-number'>{quantityLabel}</th>
                            {extra.map((column) => <th key={column.key} className={column.number ? 'is-number' : undefined}>{column.label}</th>)}
                            <th><span className='ux-visually-hidden'>Remove</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {lines.map((line, index) => {
                            const have = stockAt ? stockAt(line, index) : null
                            return (
                                <tr key={index}>
                                    <td className='inv-n'>{index + 1}</td>
                                    <td>
                                        <select className='inv-product' aria-label={`Product on line ${index + 1}`} value={line.productId} onChange={(event) => set(index, 'productId', event.target.value)}>
                                            <option value=''>Choose a product</option>
                                            {products.map((p) => <option key={p.i_d} value={p.i_d} disabled={taken.has(p.i_d) && p.i_d !== line.productId}>{nameOf(p.name, p.i_d)}</option>)}
                                        </select>
                                    </td>
                                    {places ? (
                                        <td>
                                            <select className='inv-place' aria-label={`${placeLabel} on line ${index + 1}`} value={line.location || ''} onChange={(event) => set(index, 'location', event.target.value)}>
                                                <option value=''>Same as the order</option>
                                                {places.map((p) => <option key={p} value={p}>{p}</option>)}
                                            </select>
                                        </td>
                                    ) : null}
                                    {stockAt ? <td className='is-number'>{have === null || have === undefined ? '-' : qty(have)}</td> : null}
                                    <td className='is-number'>
                                        <span className='inv-qty'>
                                            <input className='inv-num' type='number' min='0' step='any' inputMode='decimal' aria-label={`${quantityLabel} on line ${index + 1}`} value={twoDp(line.quantity)} onChange={(event) => set(index, 'quantity', event.target.value)} />
                                            {unitOf && line.productId ? <small>{unitOf(line.productId)}</small> : null}
                                        </span>
                                    </td>
                                    {extra.map((column) => <td key={column.key} className={column.number ? 'is-number' : undefined}>{column.render(line, index)}</td>)}
                                    <td><Button iconOnly small variant='quiet' aria-label={`Remove line ${index + 1}`} onClick={() => onChange(lines.length > 1 ? lines.filter((_, i) => i !== index) : [emptyLine()])}><IoClose /></Button></td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </TableRoom>
            {lines.length < max ? <Button small onClick={() => onChange([...lines, emptyLine()])}><IoAdd /> {addLabel}</Button> : null}
        </>
    )
}

/** The first problem with a set of lines, or ''. */
export const linesProblem = (lines, { needOne = 'Add at least one product with a quantity.' } = {}) => {
    const filled = lines.filter((l) => l.productId || l.quantity !== '')
    if (!filled.length) return needOne
    const missing = filled.findIndex((l) => !l.productId)
    if (missing >= 0) return `Choose a product on line ${lines.indexOf(filled[missing]) + 1}.`
    const bad = filled.find((l) => !(Number(l.quantity) > 0))
    if (bad) return `Enter a quantity above zero on line ${lines.indexOf(bad) + 1}.`
    return ''
}

export const filledLines = (lines) => lines.filter((l) => l.productId && Number(l.quantity) > 0).map((l) => ({ ...l, quantity: Number(l.quantity) }))

export default Lines
