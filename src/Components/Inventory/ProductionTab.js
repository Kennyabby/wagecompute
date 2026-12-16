import { useMemo, useState } from 'react'
import { IoAdd } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import Lines, { emptyLine, filledLines, linesProblem } from './Lines'
import { ORDER_TYPES, countOf, matches, money, nameOf, qty, round4, showDate, showWhen, today } from './inventoryFields'

const DAMAGE_REASONS = ['Damaged', 'Expired', 'Theft or missing', 'Breakage', 'Quality rejection', 'Other']

/** The recipe for one product: what one batch uses and how many it makes. */
export const BomForm = ({ product, bom, snap, busy, problem, onSave, onRemove, onClose }) => {
    const places = (snap.places || []).map((p) => p.name)
    const goods = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods' && p.i_d !== product.i_d)
    const byId = new Map((snap.products || []).map((p) => [p.i_d, p]))
    const [yields, setYields] = useState(String(bom?.yields || 1))
    const [notes, setNotes] = useState(bom?.notes || '')
    const [lines, setLines] = useState(bom?.components?.length ? bom.components.map((c) => ({ productId: c.productId, quantity: String(c.quantity), location: c.location || '' })) : [emptyLine()])
    const wrong = !(Number(yields) > 0) ? 'Enter how many one batch makes.' : linesProblem(lines, { needOne: 'Add at least one component.' })
    const batchCost = filledLines(lines).reduce((sum, l) => sum + l.quantity * (Number(byId.get(l.productId)?.costPrice) || 0), 0)
    return (
        <SlideOver
            wide
            title={`Bill of materials for ${nameOf(product.name, product.i_d)}`}
            subtitle='What one batch uses. Orders scale it to the quantity made.'
            onClose={onClose}
            footer={<>{bom && onRemove ? <Button variant='danger' onClick={onRemove} disabled={busy}>Delete it</Button> : null}<span className='ux-push' /><Button onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy || !!wrong} onClick={() => onSave({ productId: product.i_d, yields: Number(yields), notes, components: filledLines(lines) })}>{busy ? 'Saving...' : 'Save'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <div className='inv-fields'>
                <Field label='One batch makes' hint={product.salesUom || ''}><input type='number' min='0' step='any' value={yields} onChange={(event) => setYields(event.target.value)} /></Field>
                <Field label='Notes' wide><input value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} placeholder='Method, timing, anything the maker should know' /></Field>
            </div>
            <h3 className='ux-section inv-gap'>Components</h3>
            <Lines
                lines={lines} products={goods} onChange={setLines} places={places} placeLabel='Taken from' unitOf={(id) => byId.get(id)?.salesUom || ''}
                quantityLabel='Uses' addLabel='Add a component' max={100}
                extra={[{ key: 'cost', label: 'Cost', number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0)) : '-') }]}
            />
            <p className='ux-note inv-gap'>At today’s cost prices one batch costs {money(batchCost)}{Number(yields) > 0 ? `, ${money(batchCost / Number(yields))} for each one made` : ''}.</p>
            {wrong && lines.some((l) => l.productId) ? <p className='inv-error' role='alert'>{wrong}</p> : null}
        </SlideOver>
    )
}

const OrderForm = ({ start, snap, minDate, busy, problem, onSave, onClose }) => {
    const places = (snap.places || []).map((p) => p.name)
    const goods = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods')
    const byId = new Map(goods.map((p) => [p.i_d, p]))
    const boms = snap.boms || []
    const [form, setForm] = useState(() => ({
        orderType: start?.orderType || 'production', productId: start?.productId || '', quantity: start ? String(start.quantity) : '',
        outputLocation: start?.outputLocation || '', sourceLocation: start?.sourceLocation || '', postingDate: start?.postingDate && start.postingDate >= (minDate || '') ? start.postingDate : today(), notes: start?.notes || '',
        own: start ? !start.fromBom : false,
        lines: start && !start.fromBom ? start.components.map((c) => ({ productId: c.productId, quantity: String(c.quantity), location: c.location || '' })) : [emptyLine()],
    }))
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const pickProduct = (event) => {
        const product = byId.get(event.target.value)
        const setup = product?.productionSetup || {}
        setForm((was) => ({ ...was, productId: event.target.value, orderType: setup.defaultOrderType || was.orderType, outputLocation: setup.defaultOutputWarehouse || was.outputLocation, sourceLocation: setup.sourceLocation || was.sourceLocation, quantity: was.quantity || (setup.batchSize ? String(setup.batchSize) : '') }))
    }
    const type = ORDER_TYPES[form.orderType]
    const bom = boms.find((b) => b.productId === form.productId)
    const scale = bom ? (Number(form.quantity) || 0) / (Number(bom.yields) || 1) : 0
    const planned = form.own ? filledLines(form.lines) : (bom?.components || []).map((c) => ({ productId: c.productId, quantity: round4(c.quantity * scale), location: c.location || '' }))
    const from = form.sourceLocation || form.outputLocation
    const short = form.orderType === 'disassembly'
        ? ((byId.get(form.productId)?.onHand?.[from] || 0) < Number(form.quantity) ? [{ productId: form.productId, quantity: Number(form.quantity), location: from }] : [])
        : planned.filter((c) => (byId.get(c.productId)?.onHand?.[c.location || from] || 0) < c.quantity)
    const cost = planned.reduce((sum, c) => sum + c.quantity * (Number(byId.get(c.productId)?.costPrice) || 0), 0)
    const wrong = !form.productId ? 'Choose the product.' : !(Number(form.quantity) > 0) ? 'Enter how many, above zero.' : !form.outputLocation ? `Choose where ${form.orderType === 'disassembly' ? 'the parts go' : 'the goods go'}.` : form.orderType === 'disassembly' && !bom ? 'Only a product with a bill of materials can be taken apart.' : !bom && !form.own ? 'This product has no bill of materials. List what it uses below.' : form.own ? linesProblem(form.lines) : ''
    const send = () => { if (!wrong && !busy) onSave({ ...(start?._id ? { _id: start._id } : {}), orderType: form.orderType, productId: form.productId, quantity: Number(form.quantity), outputLocation: form.outputLocation, sourceLocation: form.sourceLocation || form.outputLocation, postingDate: form.postingDate, notes: form.notes, ...(form.own ? { components: filledLines(form.lines) } : {}) }) }
    return (
        <SlideOver wide title={start ? `Edit ${start.orderNumber}` : 'New production order'} subtitle='Saved as a draft. Nothing moves until it is posted.' onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button><span className='ux-push' /><Button variant='primary' onClick={send} disabled={busy || !!wrong}>{busy ? 'Saving...' : 'Save the draft'}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <div className='inv-fields'>
                <Field label='Kind'><select value={form.orderType} onChange={set('orderType')}>{Object.entries(ORDER_TYPES).map(([key, t]) => <option key={key} value={key}>{t.label}</option>)}</select></Field>
                <Field label={type.made}><select value={form.productId} onChange={pickProduct}><option value=''>Choose a product</option>{goods.map((p) => <option key={p.i_d} value={p.i_d}>{nameOf(p.name, p.i_d)}{boms.some((b) => b.productId === p.i_d) ? '' : ' (no bill of materials)'}</option>)}</select></Field>
                <Field label='How many' hint={byId.get(form.productId)?.salesUom || ''}><input type='number' min='0' step='any' value={form.quantity} onChange={set('quantity')} /></Field>
                <Field label={type.from}><select value={form.sourceLocation} onChange={set('sourceLocation')}><option value=''>Same as below</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label={type.to}><select value={form.outputLocation} onChange={set('outputLocation')}><option value=''>Choose a place</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label='Date' hint={minDate ? 'Without backlog access only today can be used.' : 'Up to today.'}><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} onChange={set('postingDate')} /></Field>
                <Field label='Notes' wide><input value={form.notes} maxLength={1000} onChange={set('notes')} /></Field>
            </div>
            {form.productId && form.orderType !== 'disassembly' ? (
                <div className='inv-gap'>
                    <label className='ux-check'><input type='checkbox' checked={form.own} onChange={(event) => setForm((was) => ({ ...was, own: event.target.checked }))} /><span>List what this order uses myself{bom ? ', instead of the bill of materials' : ''}</span></label>
                </div>
            ) : null}
            <h3 className='ux-section inv-gap'>{form.orderType === 'disassembly' ? 'Parts it gives back' : 'What it uses'}</h3>
            {form.own ? (
                <Lines lines={form.lines} products={goods.filter((p) => p.i_d !== form.productId)} onChange={(lines) => setForm((was) => ({ ...was, lines }))} places={places} placeLabel='Taken from' stockAt={(line) => (line.productId ? byId.get(line.productId)?.onHand?.[line.location || from] || 0 : null)} unitOf={(id) => byId.get(id)?.salesUom || ''} quantityLabel='Uses' addLabel='Add a component' max={100} />
            ) : planned.length ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Product</th><th>Place</th><th className='is-number'>{form.orderType === 'disassembly' ? 'Comes back' : 'Uses'}</th>{form.orderType === 'disassembly' ? null : <th className='is-number'>On hand there</th>}<th className='is-number'>Cost</th></tr></thead>
                        <tbody>{planned.map((c) => {
                            const at = c.location || (form.orderType === 'disassembly' ? form.outputLocation : from)
                            const have = byId.get(c.productId)?.onHand?.[at] || 0
                            return <tr key={c.productId}><td>{nameOf(byId.get(c.productId)?.name, c.productId)}</td><td>{at || '-'}</td><td className='is-number'>{qty(c.quantity)}</td>{form.orderType === 'disassembly' ? null : <td className='is-number'>{have < c.quantity ? <Tag tone='bad'>{qty(have)}, short</Tag> : qty(have)}</td>}<td className='is-number'>{money(c.quantity * (Number(byId.get(c.productId)?.costPrice) || 0))}</td></tr>
                        })}</tbody>
                    </table>
                </TableRoom>
            ) : <Empty>{form.productId ? (bom ? 'Enter how many to see what it uses.' : 'No bill of materials. Set one up on the product, or list the components yourself.') : 'Choose a product.'}</Empty>}
            {planned.length ? <p className='ux-note inv-gap'>At today’s cost prices this uses {money(cost)}{Number(form.quantity) > 0 && form.orderType !== 'disassembly' ? `, ${money(cost / Number(form.quantity))} for each one made` : ''}. The finished goods carry the cost of what was used.</p> : null}
            {short.length ? <div className='ux-message'><Notice tone='warn' title='Not enough stock yet'>It can be saved as a draft. It cannot be posted until the stock is there.</Notice></div> : null}
            {wrong && form.productId ? <p className='inv-error' role='alert'>{wrong}</p> : null}
        </SlideOver>
    )
}

const DamageForm = ({ snap, minDate, busy, problem, onSave, onClose, start }) => {
    const places = (snap.places || []).map((p) => p.name)
    const goods = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods')
    const byId = new Map(goods.map((p) => [p.i_d, p]))
    const [form, setForm] = useState({ location: start?.location || '', postingDate: today(), reason: start?.reason || '', notes: '', lines: start?.lines || [emptyLine()] })
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const over = filledLines(form.lines).find((l) => l.quantity > (byId.get(l.productId)?.onHand?.[form.location] || 0))
    const value = filledLines(form.lines).reduce((sum, l) => sum + l.quantity * (Number(byId.get(l.productId)?.costPrice) || 0), 0)
    const wrong = !form.location ? 'Choose the place.' : !form.reason ? 'Choose why it is written off.' : form.reason === 'Other' && !form.notes.trim() ? 'Say what happened in the notes.' : over ? `${byId.get(over.productId)?.name} has only ${qty(byId.get(over.productId)?.onHand?.[form.location] || 0)} at ${form.location}.` : linesProblem(form.lines)
    return (
        <SlideOver wide title='Write off damage or loss' subtitle='Takes the stock off and posts its cost as a loss.' onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button><span className='ux-push' /><Button variant='danger' onClick={() => { if (!wrong && !busy) onSave({ location: form.location, postingDate: form.postingDate, reason: form.reason, notes: form.notes, lines: filledLines(form.lines).map(({ productId, quantity }) => ({ productId, quantity })) }) }} disabled={busy || !!wrong}>{busy ? 'Posting...' : `Write off ${money(value)}`}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'>{problem}</Notice></div> : null}
            <div className='inv-fields'>
                <Field label='Place'><select value={form.location} onChange={set('location')}><option value=''>Choose a place</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label='Why'><select value={form.reason} onChange={set('reason')}><option value=''>Choose a reason</option>{DAMAGE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select></Field>
                <Field label='Date' hint={minDate ? 'Without backlog access only today can be used.' : 'Up to today.'}><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} onChange={set('postingDate')} /></Field>
                <Field label='Notes' wide><input value={form.notes} maxLength={1000} onChange={set('notes')} /></Field>
            </div>
            <h3 className='ux-section inv-gap'>What is written off</h3>
            <Lines lines={form.lines} products={goods} onChange={(lines) => setForm((was) => ({ ...was, lines }))} stockAt={(line) => (line.productId && form.location ? byId.get(line.productId)?.onHand?.[form.location] || 0 : null)} unitOf={(id) => byId.get(id)?.salesUom || ''} quantityLabel='Write off'
                extra={[{ key: 'value', label: 'Value', number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0)) : '-') }]} />
            {wrong && form.lines.some((l) => l.productId) ? <p className='inv-error' role='alert'>{wrong}</p> : null}
        </SlideOver>
    )
}

const ProductionTab = ({ snap, list, listFailed, reloadList, may, minDate, kept, act, busy, problem, setProblem, onMovements, damageStart }) => {
    const { prodView: view, setProdView: setView, prodQuery: query, setProdQuery: setQuery } = kept
    const [editing, setEditing] = useState(null)
    const [damaging, setDamaging] = useState(damageStart || null)
    const [openId, setOpenId] = useState(null)
    const [asking, setAsking] = useState('')
    const orders = useMemo(() => (list?.orders || []).filter((o) => matches({ search: `${o.orderNumber} ${o.productName} ${o.productId} ${o.outputLocation} ${o.createdBy}` }, query)), [list, query])
    const notes = useMemo(() => (list?.notes || []).filter((n) => matches({ search: `${n.referenceNo} ${n.location} ${n.reason} ${(n.lines || []).map((l) => l.productName).join(' ')}` }, query)), [list, query])
    const open = openId ? (list?.orders || []).find((o) => o._id === openId) : null
    const drafts = (list?.orders || []).filter((o) => o.status === 'draft').length

    if (listFailed && !list) return <LoadFailed onRetry={reloadList}>{listFailed}</LoadFailed>
    if (!list) return <Loading label='Loading production' rows={4} />
    return (
        <>
            <Tabs label='Production sections' items={[{ key: 'orders', label: `Orders (${(list.orders || []).length}${drafts ? `, ${drafts} draft` : ''})` }, { key: 'damage', label: `Damage and loss (${(list.notes || []).length})` }]} value={view} onChange={setView} />
            <div className='ux-toolbar'>
                <SearchBox label='Search' placeholder='Search by number, product, place or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                <span className='ux-push' />
                {view === 'orders' && may.produce ? <Button variant='primary' onClick={() => { setProblem(''); setEditing({ start: null }) }}><IoAdd /> New production order</Button> : null}
                {view === 'damage' && may.damage ? <Button variant='primary' onClick={() => { setProblem(''); setDamaging({}) }}><IoAdd /> Write off stock</Button> : null}
            </div>
            {view === 'orders' ? (
                orders.length ? (
                    <Card flush>
                        <Paged rows={orders} label='orders' keepAs='prod' resetKey={query}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Order</th><th>Kind</th><th>Product</th><th className='is-number'>Quantity</th><th>Places</th><th>Date</th><th className='is-number'>Cost</th><th>Where it is</th></tr></thead>
                                <tbody>{page.map((o) => (
                                    <tr key={o._id}>
                                        <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setOpenId(o._id) }}>{o.orderNumber}</button></td>
                                        <td>{ORDER_TYPES[o.orderType]?.label || o.orderType}</td>
                                        <td>{nameOf(o.productName, o.productId)}</td>
                                        <td className='is-number'>{qty(o.quantity)}</td>
                                        <td>{o.sourceLocation && o.sourceLocation !== o.outputLocation ? `${o.sourceLocation} to ${o.outputLocation}` : o.outputLocation}</td>
                                        <td><span className='ux-date'>{showDate(o.postingDate)}</span></td>
                                        <td className='is-number'>{o.status === 'posted' ? money(Math.abs(o.cost || 0)) : '-'}</td>
                                        <td>{o.status === 'posted' ? <Tag tone='good'>Posted</Tag> : <Tag>Draft</Tag>}<small className='inv-sub'>{o.postedBy || o.createdBy}</small></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    </Card>
                ) : <Empty title='No production orders'>{may.produce ? 'Set up a bill of materials on a product, then start an order here. Production, assembly and taking apart all work the same way.' : 'Production needs the Post production permission.'}</Empty>
            ) : notes.length ? (
                <Card flush>
                    <Paged rows={notes} label='write-offs' keepAs='dmg' resetKey={query}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>Number</th><th>Date</th><th>Place</th><th>Why</th><th>Products</th><th className='is-number'>Value</th><th>By</th></tr></thead>
                            <tbody>{page.map((n) => (
                                <tr key={n._id}>
                                    <td><button type='button' className='ux-row-button' onClick={() => onMovements(n.referenceNo)}>{n.referenceNo}</button></td>
                                    <td><span className='ux-date'>{showDate(n.postingDate)}</span></td>
                                    <td>{n.location}</td>
                                    <td>{n.reason}{n.notes ? <small className='inv-sub'>{n.notes}</small> : null}</td>
                                    <td>{(n.lines || []).map((l) => `${qty(l.quantity)} ${l.productName}`).join(', ')}</td>
                                    <td className='is-number'>{money(Math.abs(n.value || 0))}</td>
                                    <td>{n.createdBy || '-'}<small className='inv-sub'>{showWhen(n.createdAt)}</small></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title='Nothing written off'>Damaged, expired or missing stock is taken off here, with its reason.</Empty>}

            {open && !editing ? (
                <SlideOver wide title={`${open.orderNumber}, ${ORDER_TYPES[open.orderType]?.label || ''}`} subtitle={`${ORDER_TYPES[open.orderType]?.made} ${qty(open.quantity)} ${open.productName}`} onClose={() => setOpenId(null)}
                    footer={open.status === 'draft' && may.produce ? <><Button variant='danger' disabled={busy} onClick={() => setAsking('delete')}>Delete the draft</Button><span className='ux-push' /><Button disabled={busy} onClick={() => { setProblem(''); setEditing({ start: open }) }}>Edit</Button><Button variant='primary' disabled={busy} onClick={() => setAsking('post')}>Post it</Button></> : <>{open.status === 'posted' ? <Button onClick={() => onMovements(open.orderNumber)}>See the stock lines</Button> : null}</>}>
                    {problem && !asking ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
                    <dl className='ux-facts inv-facts'>
                        <div><dt>Where it is</dt><dd>{open.status === 'posted' ? <Tag tone='good'>Posted</Tag> : <Tag>Draft</Tag>}</dd></div>
                        <div><dt>Date</dt><dd><span className='ux-date'>{showDate(open.postingDate)}</span></dd></div>
                        <div><dt>{ORDER_TYPES[open.orderType]?.from}</dt><dd>{open.sourceLocation}</dd></div>
                        <div><dt>{ORDER_TYPES[open.orderType]?.to}</dt><dd>{open.outputLocation}</dd></div>
                        <div><dt>Written by</dt><dd>{open.createdBy}<small className='inv-sub'>{showWhen(open.createdAt)}</small></dd></div>
                        {open.postedBy ? <div><dt>Posted by</dt><dd>{open.postedBy}<small className='inv-sub'>{showWhen(open.postedAt)}</small></dd></div> : null}
                        {open.status === 'posted' ? <div><dt>Cost</dt><dd>{money(Math.abs(open.cost || 0))}</dd></div> : null}
                        <div><dt>Components</dt><dd>{open.fromBom ? `From the bill of materials${open.bomYields ? `, which makes ${qty(open.bomYields)} a batch` : ''}` : 'Listed on the order'}</dd></div>
                        {open.notes ? <div><dt>Notes</dt><dd>{open.notes}</dd></div> : null}
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th>Place</th><th className='is-number'>{open.orderType === 'disassembly' ? 'Comes back' : 'Uses'}</th></tr></thead>
                            <tbody>{(open.components || []).map((c) => <tr key={c.productId}><td>{nameOf(c.productName, c.productId)}</td><td>{c.location}</td><td className='is-number'>{qty(c.quantity)}</td></tr>)}</tbody>
                        </table>
                    </TableRoom>
                </SlideOver>
            ) : null}
            {asking === 'post' && open ? (
                <Dialog title={`Post ${open.orderNumber}?`} onClose={() => setAsking('')} onSubmit={() => act('inventory/postProduction', { orderId: open._id }, 'The order could not be posted.', () => { setAsking(''); reloadList() })} footer={<><Button onClick={() => setAsking('')}>Not yet</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Posting...' : 'Post it'}</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'>{problem}</Notice></div> : null}
                    <p>{open.orderType === 'disassembly' ? `${qty(open.quantity)} ${open.productName} leave ${open.sourceLocation} and their parts go to ${open.outputLocation}.` : `${countOf((open.components || []).length, 'component is', 'components are')} taken from stock and ${qty(open.quantity)} ${open.productName} go into ${open.outputLocation}.`} Costs are taken at today’s cost prices and posted to the ledger. It cannot be changed afterwards.</p>
                </Dialog>
            ) : null}
            {asking === 'delete' && open ? (
                <Dialog title={`Delete the draft ${open.orderNumber}?`} onClose={() => setAsking('')} onSubmit={() => act('inventory/removeProduction', { orderId: open._id }, 'The draft could not be deleted.', () => { setAsking(''); setOpenId(null); reloadList() })} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={busy}>Delete the draft</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not deleted'>{problem}</Notice></div> : null}
                    <p>It was never posted, so no stock changes. This cannot be undone.</p>
                </Dialog>
            ) : null}
            {editing ? <OrderForm start={editing.start} snap={snap} minDate={minDate} busy={busy} problem={problem} onClose={() => { setProblem(''); setEditing(null) }} onSave={(order) => act('inventory/saveProduction', { order }, 'The order could not be saved.', (resp) => { setEditing(null); reloadList(); if (resp.order?._id) setOpenId(resp.order._id) })} /> : null}
            {damaging ? <DamageForm start={damaging} snap={snap} minDate={minDate} busy={busy} problem={problem} onClose={() => { setProblem(''); setDamaging(null) }} onSave={(note) => act('inventory/postDamage', { note }, 'The write-off could not be posted.', () => { setDamaging(null); reloadList() })} /> : null}
        </>
    )
}

export default ProductionTab
