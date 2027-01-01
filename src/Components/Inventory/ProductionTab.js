import { useEffect, useMemo, useState } from 'react'
import { IoAdd } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import useWho from './useWho'
import StockTrail from './StockTrail'
import { ApprovalFacts, ApprovalNotices, DecideDialog, StatusTag, canDecide, isFinalRank, useMe } from './approvalBits'
import Lines, { emptyLine, filledLines, linesProblem } from './Lines'
import { ORDER_TYPES, countOf, matches, money, nameOf, qty, round4, showDate, showWhen, today } from './inventoryFields'
import { CostLinePicker, CostLineWords, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'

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
    const expected = useExpectedCosts()
    const batchExpected = filledLines(lines).reduce((sum, l) => sum + expected.part(l.productId, l.quantity * (Number(byId.get(l.productId)?.costPrice) || 0)), 0)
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
                <Field label='One batch makes' hint={product.salesUom || ''}><input type='number' min='0' step='any' value={twoDp(yields)} onChange={(event) => setYields(event.target.value)} /></Field>
                <Field label='Notes' wide><input value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} placeholder='Method, timing, anything the maker should know' /></Field>
            </div>
            <h3 className='ux-section inv-gap'>Components</h3>
            <Lines
                lines={lines} products={goods} onChange={setLines} places={places} placeLabel='Taken from' unitOf={(id) => byId.get(id)?.salesUom || ''}
                quantityLabel='Uses' addLabel='Add a component' max={100}
                extra={[{ key: 'cost', label: 'Cost', number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0)) : '-') }, ...(expected.show ? [{ key: 'expected', label: EXPECTED_LABEL, number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(expected.part(line.productId, Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0))) : '-') }] : [])]}
            />
            <p className='ux-note inv-gap'>At today’s cost prices one batch costs {money(batchCost)}{Number(yields) > 0 ? `, ${money(batchCost / Number(yields))} for each one made` : ''}.{batchExpected ? ` ${money(batchExpected)} of it is expected, from goods with no vendor invoice yet.` : ''}</p>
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
    const expected = useExpectedCosts()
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
                <Field label='How many' hint={byId.get(form.productId)?.salesUom || ''}><input type='number' min='0' step='any' value={twoDp(form.quantity)} onChange={set('quantity')} /></Field>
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
                        <thead><tr><th>Product</th><th>Place</th><th className='is-number'>{form.orderType === 'disassembly' ? 'Comes back' : 'Uses'}</th>{form.orderType === 'disassembly' ? null : <th className='is-number'>On hand there</th>}<th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}</tr></thead>
                        <tbody>{planned.map((c) => {
                            const at = c.location || (form.orderType === 'disassembly' ? form.outputLocation : from)
                            const have = byId.get(c.productId)?.onHand?.[at] || 0
                            return <tr key={c.productId}><td>{nameOf(byId.get(c.productId)?.name, c.productId)}</td><td>{at || '-'}</td><td className='is-number'>{qty(c.quantity)}</td>{form.orderType === 'disassembly' ? null : <td className='is-number'>{have < c.quantity ? <Tag tone='bad'>{qty(have)}, short</Tag> : qty(have)}</td>}<td className='is-number'>{money(c.quantity * (Number(byId.get(c.productId)?.costPrice) || 0))}</td>{expected.show ? <td className='is-number'>{money(expected.part(c.productId, c.quantity * (Number(byId.get(c.productId)?.costPrice) || 0)))}</td> : null}</tr>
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

const DamageForm = ({ snap, minDate, busy, problem, onSave, onClose, start, finalRank = false }) => {
    const places = (snap.places || []).map((p) => p.name)
    const goods = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods')
    const byId = new Map(goods.map((p) => [p.i_d, p]))
    const [form, setForm] = useState({ location: start?.location || '', postingDate: today(), reason: start?.reason || '', notes: '', lines: start?.lines || [emptyLine()] })
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const costs = useCostLines()
    const expected = useExpectedCosts()
    const over = filledLines(form.lines).find((l) => l.quantity > (byId.get(l.productId)?.onHand?.[form.location] || 0))
    const value = filledLines(form.lines).reduce((sum, l) => sum + l.quantity * (Number(byId.get(l.productId)?.costPrice) || 0), 0)
    const wrong = !form.location ? 'Choose the place.' : !form.reason ? 'Choose why it is written off.' : form.reason === 'Other' && !form.notes.trim() ? 'Say what happened in the notes.' : over ? `${byId.get(over.productId)?.name} has only ${qty(byId.get(over.productId)?.onHand?.[form.location] || 0)} at ${form.location}.` : linesProblem(form.lines)
    return (
        <SlideOver wide title='Write off damage or loss' subtitle={finalRank ? 'You approve at the final rank, so the stock comes off and its cost is posted as a loss now.' : 'Sent for approval. The stock comes off, and its cost is posted as a loss, once it is fully approved.'} onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button><span className='ux-push' /><Button variant='danger' onClick={() => { if (!wrong && !busy) onSave({ location: form.location, postingDate: form.postingDate, reason: form.reason, notes: form.notes, ...(form.costLines?.length ? { costLines: form.costLines } : {}), lines: filledLines(form.lines).map(({ productId, quantity }) => ({ productId, quantity })) }) }} disabled={busy || !!wrong}>{busy ? 'Sending...' : finalRank ? `Approve and write off ${money(value)}` : `Send ${money(value)} for approval`}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not sent'>{problem}</Notice></div> : null}
            <div className='inv-fields'>
                <Field label='Place'><select value={form.location} onChange={set('location')}><option value=''>Choose a place</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label='Why'><select value={form.reason} onChange={set('reason')}><option value=''>Choose a reason</option>{DAMAGE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select></Field>
                <Field label='Date' hint={minDate ? 'Without backlog access only today can be used.' : 'Up to today.'}><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} onChange={set('postingDate')} /></Field>
                <Field label='Notes' wide><input value={form.notes} maxLength={1000} onChange={set('notes')} /></Field>
                <CostLinePicker costs={costs} value={form.costLines} onChange={(costLines) => setForm((was) => ({ ...was, costLines }))} disabled={busy} />
            </div>
            <h3 className='ux-section inv-gap'>What is written off</h3>
            <Lines lines={form.lines} products={goods} onChange={(lines) => setForm((was) => ({ ...was, lines }))} stockAt={(line) => (line.productId && form.location ? byId.get(line.productId)?.onHand?.[form.location] || 0 : null)} unitOf={(id) => byId.get(id)?.salesUom || ''} quantityLabel='Write off'
                extra={[{ key: 'value', label: 'Value', number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0)) : '-') }, ...(expected.show ? [{ key: 'expected', label: EXPECTED_LABEL, number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(expected.part(line.productId, Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0))) : '-') }] : [])]} />
            {wrong && form.lines.some((l) => l.productId) ? <p className='inv-error' role='alert'>{wrong}</p> : null}
        </SlideOver>
    )
}

const ORDER_FILTERS = [['', 'Every order'], ['forme', 'Waiting for my approval'], ['requested', 'Waiting for approval'], ['draft', 'Drafts'], ['rejected', 'Turned down'], ['posted', 'Posted'], ['withdrawn', 'Withdrawn']]

// openRef: { kind: 'order' | 'note', ref, id } from a stock line, opened once
// the list is in; onOpenRefDone(found) is told either way.
const ProductionTab = ({ snap, list, listFailed, reloadList, may, minDate, kept, act, busy, problem, setProblem, onMovements, damageStart, openRef, onOpenRefDone }) => {
    const who = useWho()
    const me = useMe()
    const expected = useExpectedCosts()
    const { prodView: view, setProdView: setView, prodQuery: query, setProdQuery: setQuery } = kept
    const [editing, setEditing] = useState(null)
    const [damaging, setDamaging] = useState(damageStart || null)
    const [openId, setOpenId] = useState(null)
    const [noteId, setNoteId] = useState(null)
    const [asking, setAsking] = useState('')
    const [filter, setFilter] = useState('')
    const ranks = list?.ranks || {}
    useEffect(() => {
        if (!openRef || !list) return
        const order = openRef.kind === 'order' ? (list.orders || []).find((o) => o._id === openRef.id || o.orderNumber === openRef.ref) : null
        const found = openRef.kind === 'note' ? (list.notes || []).find((n) => n.referenceNo === openRef.ref) : null
        if (order) { setView('orders'); setFilter(''); setQuery(''); setOpenId(order._id) }
        if (found) { setView('damage'); setFilter(''); setQuery(''); setNoteId(found._id) }
        onOpenRefDone?.(!!(order || found))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openRef, list])
    const lower = (value) => String(value || '').trim().toLowerCase()
    const mine = (record) => lower(record?.createdBy) === lower(me) || may.admin
    const fits = (record, rank) => !filter || (filter === 'forme' ? canDecide(record, me, rank) : (record.status || 'posted') === filter)
    const orders = useMemo(() => (list?.orders || []).filter((o) => fits(o, ranks.production) && matches({ search: `${o.orderNumber} ${o.productName} ${o.productId} ${o.outputLocation} ${o.createdBy}` }, query)), [list, query, filter, me]) // eslint-disable-line react-hooks/exhaustive-deps
    const notes = useMemo(() => (list?.notes || []).filter((n) => fits(n, ranks.damage) && matches({ search: `${n.referenceNo} ${n.location} ${n.reason} ${(n.lines || []).map((l) => l.productName).join(' ')}` }, query)), [list, query, filter, me]) // eslint-disable-line react-hooks/exhaustive-deps
    const open = openId ? (list?.orders || []).find((o) => o._id === openId) : null
    const note = noteId ? (list?.notes || []).find((n) => n._id === noteId) : null
    const drafts = (list?.orders || []).filter((o) => o.status === 'draft').length
    const forMe = {
        orders: (list?.orders || []).filter((o) => canDecide(o, me, ranks.production)).length,
        damage: (list?.notes || []).filter((n) => canDecide(n, me, ranks.damage)).length,
    }
    const finalFor = (rank) => isFinalRank(rank)

    if (listFailed && !list) return <LoadFailed onRetry={reloadList}>{listFailed}</LoadFailed>
    if (!list) return <Loading label='Loading production' rows={4} />
    const waitingHere = view === 'orders' ? forMe.orders : forMe.damage
    return (
        <>
            <Tabs label='Production sections' items={[{ key: 'orders', label: `Orders (${(list.orders || []).length}${drafts ? `, ${drafts} draft` : ''}${forMe.orders ? `, ${forMe.orders} for you` : ''})` }, { key: 'damage', label: `Damage and loss (${(list.notes || []).length}${forMe.damage ? `, ${forMe.damage} for you` : ''})` }]} value={view} onChange={(key) => { setView(key); setFilter('') }} />
            {waitingHere && filter !== 'forme' ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(waitingHere, view === 'orders' ? 'order waits' : 'write-off waits', view === 'orders' ? 'orders wait' : 'write-offs wait')} for your approval`} action={<Button small onClick={() => setFilter('forme')}>Show them</Button>}>
                        Open each one to see what it changes before you approve it or turn it down.
                    </Notice>
                </div>
            ) : null}
            <div className='ux-toolbar'>
                <SearchBox label='Search' placeholder='Search by number, product, place or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Show' value={filter} onChange={(event) => setFilter(event.target.value)}>
                    {ORDER_FILTERS.filter(([value]) => view === 'orders' || value !== 'draft').map(([value, label]) => <option key={value} value={value}>{view === 'damage' && value === '' ? 'Every write-off' : label}</option>)}
                </select>
                <span className='ux-push' />
                {view === 'orders' && may.produce ? <Button variant='primary' onClick={() => { setProblem(''); setEditing({ start: null }) }}><IoAdd /> New production order</Button> : null}
                {view === 'damage' && may.damage ? <Button variant='primary' onClick={() => { setProblem(''); setDamaging({}) }}><IoAdd /> Write off stock</Button> : null}
            </div>
            {view === 'orders' ? (
                orders.length ? (
                    <Card flush>
                        <Paged rows={orders} label='orders' keepAs='prod' resetKey={`${query}|${filter}`}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Order</th><th>Kind</th><th>Product</th><th className='is-number'>Quantity</th><th>Places</th><th>Date</th><th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th>Where it is</th></tr></thead>
                                <tbody>{page.map((o) => (
                                    <tr key={o._id}>
                                        <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setOpenId(o._id) }}>{o.orderNumber}</button></td>
                                        <td>{ORDER_TYPES[o.orderType]?.label || o.orderType}</td>
                                        <td>{nameOf(o.productName, o.productId)}</td>
                                        <td className='is-number'>{qty(o.quantity)}</td>
                                        <td>{o.sourceLocation && o.sourceLocation !== o.outputLocation ? `${o.sourceLocation} to ${o.outputLocation}` : o.outputLocation}</td>
                                        <td><span className='ux-date'>{showDate(o.postingDate)}</span></td>
                                        <td className='is-number'>{o.status === 'posted' ? money(Math.abs(o.cost || 0) + (Number(o.costAdjusted) || 0)) : '-'}</td>
                                        {expected.show ? <td className='is-number'>{expected.ref(o._id) ? money(expected.ref(o._id)) : '-'}</td> : null}
                                        <td><StatusTag status={o.status} />{canDecide(o, me, ranks.production) ? <Tag tone='warn'>Needs you</Tag> : null}<small className='inv-sub'>{who(o.approvedBy || o.requestedBy || o.createdBy)}</small></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    </Card>
                ) : <Empty title={filter || query ? 'Nothing matches' : 'No production orders'}>{filter || query ? 'Clear the search or choose Every order.' : may.produce ? 'Set up a bill of materials on a product, then start an order here. Production, assembly and taking apart all work the same way.' : 'Production needs the Write production orders permission.'}</Empty>
            ) : notes.length ? (
                <Card flush>
                    <Paged rows={notes} label='write-offs' keepAs='dmg' resetKey={`${query}|${filter}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>Number</th><th>Date</th><th>Place</th><th>Why</th><th>Products</th><th className='is-number'>Value</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th>Where it is</th></tr></thead>
                            <tbody>{page.map((n) => (
                                <tr key={n._id}>
                                    <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setNoteId(n._id) }}>{n.referenceNo}</button></td>
                                    <td><span className='ux-date'>{showDate(n.postingDate)}</span></td>
                                    <td>{n.location}</td>
                                    <td>{n.reason}{n.notes ? <small className='inv-sub'>{n.notes}</small> : null}</td>
                                    <td>{(n.lines || []).map((l) => `${qty(l.quantity)} ${l.productName}`).join(', ')}</td>
                                    <td className='is-number'>{money(Math.abs(n.value || 0))}</td>
                                    {expected.show ? <td className='is-number'>{expected.ref(n.referenceNo) ? money(expected.ref(n.referenceNo)) : '-'}</td> : null}
                                    <td><StatusTag status={n.status} />{canDecide(n, me, ranks.damage) ? <Tag tone='warn'>Needs you</Tag> : null}<small className='inv-sub'>{who(n.approvedBy || n.requestedBy || n.createdBy)}, {showWhen(n.approvedAt || n.createdAt)}</small></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title={filter || query ? 'Nothing matches' : 'Nothing written off'}>{filter || query ? 'Clear the search or choose Every write-off.' : 'Damaged, expired or missing stock is taken off here, with its reason, once it is approved.'}</Empty>}

            {open && !editing ? (
                <SlideOver wide title={`${open.orderNumber}, ${ORDER_TYPES[open.orderType]?.label || ''}`} subtitle={`${ORDER_TYPES[open.orderType]?.made} ${qty(open.quantity)} ${open.productName}`} onClose={() => setOpenId(null)}
                    footer={(
                        <>
                            {['draft', 'rejected'].includes(open.status) && mine(open) && may.produce ? <Button variant='danger' disabled={busy} onClick={() => setAsking('delete')}>Delete the draft</Button> : null}
                            {open.status === 'requested' && mine(open) ? <Button disabled={busy} onClick={() => act('inventory/withdrawProduction', { orderId: open._id }, 'The order could not be withdrawn.', () => reloadList())}>Withdraw to a draft</Button> : null}
                            {open.status === 'posted' ? <Button onClick={() => onMovements(open.orderNumber)}>See the stock lines</Button> : null}
                            <span className='ux-push' />
                            {['draft', 'rejected'].includes(open.status) && mine(open) && may.produce ? <Button disabled={busy} onClick={() => { setProblem(''); setEditing({ start: open }) }}>Edit</Button> : null}
                            {['draft', 'rejected'].includes(open.status) && mine(open) && may.produce ? <Button variant='primary' disabled={busy} onClick={() => setAsking('send')}>{finalFor(ranks.production) ? 'Approve and post' : open.status === 'rejected' ? 'Send it again' : 'Send for approval'}</Button> : null}
                            {canDecide(open, me, ranks.production) ? <Button disabled={busy} onClick={() => setAsking('reject')}>Turn it down</Button> : null}
                            {canDecide(open, me, ranks.production) ? <Button variant='primary' disabled={busy} onClick={() => setAsking('approve')}>{finalFor(ranks.production) ? 'Approve and post' : `Approve at rank ${ranks.production.level}`}</Button> : null}
                        </>
                    )}>
                    {problem && !asking ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
                    <ApprovalNotices record={open} me={me} rank={ranks.production} who={who} mine={mine(open)} />
                    <dl className='ux-facts inv-facts'>
                        <div><dt>Where it is</dt><dd><StatusTag status={open.status} /></dd></div>
                        <div><dt>Date</dt><dd><span className='ux-date'>{showDate(open.postingDate)}</span></dd></div>
                        <div><dt>{ORDER_TYPES[open.orderType]?.from}</dt><dd>{open.sourceLocation}</dd></div>
                        <div><dt>{ORDER_TYPES[open.orderType]?.to}</dt><dd>{open.outputLocation}</dd></div>
                        <div><dt>Written by</dt><dd>{who(open.createdBy)}<small className='inv-sub'>{showWhen(open.createdAt)}</small></dd></div>
                        <ApprovalFacts record={open} who={who} />
                        {open.status === 'posted' ? <div><dt>Cost</dt><dd>{money(Math.abs(open.cost || 0) + (Number(open.costAdjusted) || 0))}{open.costAdjusted ? <small className='inv-sub'>{`${money(Math.abs(open.cost || 0))} when posted, corrected since for costs entered late`}</small> : null}</dd></div> : null}
                        {expected.ref(open._id) ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL}</dt><dd>{money(expected.ref(open._id))}</dd></div> : null}
                        <div><dt>Components</dt><dd>{open.fromBom ? `From the bill of materials${open.bomYields ? `, which makes ${qty(open.bomYields)} a batch` : ''}` : 'Listed on the order'}</dd></div>
                        {open.notes ? <div><dt>Notes</dt><dd>{open.notes}</dd></div> : null}
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th>Place</th><th className='is-number'>{open.orderType === 'disassembly' ? 'Comes back' : 'Uses'}</th></tr></thead>
                            <tbody>{(open.components || []).map((c) => <tr key={c.productId}><td>{nameOf(c.productName, c.productId)}</td><td>{c.location}</td><td className='is-number'>{qty(c.quantity)}</td></tr>)}</tbody>
                        </table>
                    </TableRoom>
                    {open.status !== 'draft' || open.hasStockTrail ? <StockTrail body={{ kind: 'production', id: open._id }} version={`${open.status}-${(open.history || []).length}`} names={new Map([[open.productId, open.productName], ...(open.components || []).map((c) => [c.productId, c.productName])])} status={open.status} /> : null}
                </SlideOver>
            ) : null}

            {note ? (
                <SlideOver wide title={note.referenceNo} subtitle={`${note.reason} at ${note.location}`} onClose={() => setNoteId(null)}
                    footer={(
                        <>
                            {['requested', 'rejected'].includes(note.status) && mine(note) ? <Button variant='danger' disabled={busy} onClick={() => act('inventory/withdrawDamage', { noteId: note._id }, 'The note could not be withdrawn.', () => reloadList())}>Withdraw it</Button> : null}
                            {note.status === 'posted' ? <Button onClick={() => onMovements(note.referenceNo)}>See the stock lines</Button> : null}
                            <span className='ux-push' />
                            {canDecide(note, me, ranks.damage) ? <Button disabled={busy} onClick={() => setAsking('reject-note')}>Turn it down</Button> : null}
                            {canDecide(note, me, ranks.damage) ? <Button variant='primary' disabled={busy} onClick={() => setAsking('approve-note')}>{finalFor(ranks.damage) ? 'Approve and post' : `Approve at rank ${ranks.damage.level}`}</Button> : null}
                        </>
                    )}>
                    {problem && !asking ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
                    <ApprovalNotices record={note} me={me} rank={ranks.damage} who={who} mine={mine(note)} />
                    <dl className='ux-facts inv-facts'>
                        <div><dt>Where it is</dt><dd><StatusTag status={note.status} /></dd></div>
                        <div><dt>Date</dt><dd><span className='ux-date'>{showDate(note.postingDate)}</span></dd></div>
                        <div><dt>Place</dt><dd>{note.location}</dd></div>
                        <div><dt>Why</dt><dd>{note.reason}</dd></div>
                        {note.notes ? <div><dt>Notes</dt><dd>{note.notes}</dd></div> : null}
                        {note.costLines?.length ? <div><dt>Cost lines</dt><dd><CostLineWords ids={note.costLines} /></dd></div> : null}
                        <div><dt>{note.status === 'posted' ? 'Value written off' : 'Value at today’s cost'}</dt><dd>{money(Math.abs(note.value || 0))}</dd></div>
                        {expected.ref(note.referenceNo) ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL}</dt><dd>{money(expected.ref(note.referenceNo))}</dd></div> : null}
                        <div><dt>Written by</dt><dd>{who(note.createdBy)}<small className='inv-sub'>{showWhen(note.createdAt)}</small></dd></div>
                        <ApprovalFacts record={note} who={who} />
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-number'>Quantity</th>{note.status === 'posted' ? <th className='is-number'>Value</th> : null}</tr></thead>
                            <tbody>{(note.lines || []).map((l) => <tr key={l.productId}><td>{nameOf(l.productName, l.productId)}</td><td className='is-number'>{qty(l.quantity)}</td>{note.status === 'posted' ? <td className='is-number'>{money(Math.abs(l.totalCost || 0))}</td> : null}</tr>)}</tbody>
                        </table>
                    </TableRoom>
                    <StockTrail body={{ kind: 'damage', id: note._id }} version={`${note.status}-${(note.history || []).length}`} names={new Map((note.lines || []).map((l) => [l.productId, l.productName]))} status={note.status} />
                </SlideOver>
            ) : null}

            {asking === 'send' && open ? (
                <Dialog title={finalFor(ranks.production) ? `Approve and post ${open.orderNumber}?` : `Send ${open.orderNumber} for approval?`} onClose={() => setAsking('')} onSubmit={() => act('inventory/requestProduction', { orderId: open._id }, 'The order could not be sent.', () => { setAsking(''); reloadList() })} footer={<><Button onClick={() => setAsking('')}>Not yet</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Sending...' : finalFor(ranks.production) ? 'Approve and post' : 'Send for approval'}</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not sent'>{problem}</Notice></div> : null}
                    <p>{open.orderType === 'disassembly' ? `${qty(open.quantity)} ${open.productName} leave ${open.sourceLocation} and their parts go to ${open.outputLocation}.` : `${countOf((open.components || []).length, 'component is', 'components are')} taken from stock and ${qty(open.quantity)} ${open.productName} go into ${open.outputLocation}.`} {finalFor(ranks.production) ? 'You approve at the final rank, so it posts now at today’s cost prices and cannot be changed afterwards.' : ranks.production ? `Your approval at rank ${ranks.production.level} goes on it, and it waits for an approver above your rank.` : 'It waits for someone on the approval rules. Nothing changes in stock until it is fully approved.'}</p>
                </Dialog>
            ) : null}
            {(asking === 'approve' || asking === 'reject') && open ? (
                <DecideDialog name={open.orderNumber} rank={ranks.production} approve={asking === 'approve'} busy={busy} problem={problem}
                    describe={asking === 'approve' ? `${ORDER_TYPES[open.orderType]?.made} ${qty(open.quantity)} ${open.productName}, using ${countOf((open.components || []).length, 'component', 'components')}.` : ''}
                    onClose={() => setAsking('')}
                    onSubmit={(text) => act('inventory/decideProduction', { orderId: open._id, approve: asking === 'approve', note: text }, 'The order could not be decided.', () => { setAsking(''); reloadList() })} />
            ) : null}
            {(asking === 'approve-note' || asking === 'reject-note') && note ? (
                <DecideDialog name={note.referenceNo} rank={ranks.damage} approve={asking === 'approve-note'} busy={busy} problem={problem}
                    describe={asking === 'approve-note' ? `${countOf((note.lines || []).length, 'product', 'products')} leave ${note.location}, about ${money(Math.abs(note.value || 0))} at today’s cost.` : ''}
                    onClose={() => setAsking('')}
                    onSubmit={(text) => act('inventory/decideDamage', { noteId: note._id, approve: asking === 'approve-note', note: text }, 'The note could not be decided.', () => { setAsking(''); reloadList() })} />
            ) : null}
            {asking === 'delete' && open ? (
                <Dialog title={`Delete the draft ${open.orderNumber}?`} onClose={() => setAsking('')} onSubmit={() => act('inventory/removeProduction', { orderId: open._id }, 'The draft could not be deleted.', () => { setAsking(''); setOpenId(null); reloadList() })} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={busy}>Delete the draft</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not deleted'>{problem}</Notice></div> : null}
                    <p>It was never posted, so no stock changes. This cannot be undone.</p>
                </Dialog>
            ) : null}
            {editing ? <OrderForm start={editing.start} snap={snap} minDate={minDate} busy={busy} problem={problem} onClose={() => { setProblem(''); setEditing(null) }} onSave={(order) => act('inventory/saveProduction', { order }, 'The order could not be saved.', (resp) => { setEditing(null); reloadList(); if (resp.order?._id) setOpenId(resp.order._id) })} /> : null}
            {damaging ? <DamageForm start={damaging} snap={snap} minDate={minDate} busy={busy} problem={problem} finalRank={finalFor(ranks.damage)} onClose={() => { setProblem(''); setDamaging(null) }} onSave={(text) => act('inventory/postDamage', { note: text }, 'The write-off could not be sent.', () => { setDamaging(null); reloadList() })} /> : null}
        </>
    )
}

export default ProductionTab
