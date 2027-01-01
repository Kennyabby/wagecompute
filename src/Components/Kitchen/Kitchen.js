import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoRefresh, IoTrashOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SectionHead, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useKept, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { money } from '../Attendance/attendanceFields'
import { CostLinePicker, useCostLines } from '../Shared/costLines'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import './Kitchen.css'

// What a ticket can move to next, and the words on its button.
const NEXT = { new: ['cooking', 'Start cooking'], cooking: ['ready', 'Ready'], ready: ['served', 'Served'] }
const COLUMNS = [['new', 'New'], ['cooking', 'Cooking'], ['ready', 'Ready']]
// The reasons Inventory takes on a damage and loss note.
const REASONS = ['Damaged', 'Expired', 'Theft or missing', 'Breakage', 'Quality rejection', 'Other']
const REFRESH_MS = 15000
const today = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const minutesSince = (ms, now) => (ms ? Math.max(0, Math.floor((now - ms) / 60000)) : 0)
const nameOf = (product) => (product ? `${product.name} (${product.i_d})` : '')

const Kitchen = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, products, getProducts, company, wrhs } = useContext(ContextProvider)
    const ask = (path, body = {}) => fetchServer('POST', body, `kitchen/${path}`, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const who = useWho()
    const expected = useExpectedCosts()

    const [tab, setTab] = useKept('tab', 'display')
    const [station, setStation] = useKept('station', '')
    const [board, setBoard] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const [setup, setSetup] = useState(null)
    const [form, setForm] = useState(null)
    const [clock, setClock] = useState(Date.now())
    const skew = useRef(0)
    const turn = useRef(0)

    const loadBoard = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('board', { station })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The kitchen display could not be loaded. Check the connection and try again.'); return }
        // Timers follow the server's clock, so a till with the wrong time does not skew them.
        skew.current = Number(resp.now || Date.now()) - Date.now()
        setFailed('')
        setBoard(resp)
    }
    const loadSetup = async () => {
        setSetup(null)
        const resp = await ask('recipes')
        setSetup(resp?.ok ? resp : { failed: resp?.mess || 'Recipes could not be loaded.' })
    }
    useEffect(() => { loadBoard() }, [station]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (tab !== 'display') return undefined
        const every = setInterval(() => { loadBoard() }, REFRESH_MS)
        const tick = setInterval(() => setClock(Date.now()), 30000)
        return () => { clearInterval(every); clearInterval(tick) }
    }, [tab, station]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (['recipes', 'stations'].includes(tab) && board?.may?.recipes && !setup) loadSetup() }, [tab, board]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if ((tab !== 'display') && !(products || []).length && getProducts) getProducts(company) }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

    const may = board?.may || {}
    const now = clock + skew.current
    const byId = useMemo(() => new Map((products || []).map((p) => [String(p.i_d), p])), [products])

    const bump = async (ticket, to) => {
        setBusy(ticket.key)
        setProblem('')
        const resp = await ask('bump', { orderNumber: ticket.orderNumber, station: ticket.station, to })
        setBusy('')
        if (!resp?.ok) { setProblem(resp?.mess || 'The ticket could not be moved. Check the connection and try again.'); return }
        await loadBoard()
    }
    const save = async (path, body, after) => {
        setBusy(path)
        setProblem('')
        const resp = await fetchServer('POST', body, path, server)
        setBusy('')
        if (!resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return null }
        say(resp.mess || 'Saved.')
        if (after) after(resp)
        return resp
    }

    const tabs = [
        { key: 'display', label: 'Display' },
        ...(may.recipes ? [{ key: 'recipes', label: 'Recipes' }, { key: 'stations', label: 'Stations' }] : []),
        ...(may.wastage ? [{ key: 'wastage', label: 'Wastage' }] : []),
    ]

    const ticketCard = (t) => {
        const waited = minutesSince(t.state === 'cooking' ? t.startedAt : t.state === 'ready' ? t.readyAt : t.placedAt, now)
        const late = t.state !== 'ready' && minutesSince(t.placedAt, now) >= 20
        const next = NEXT[t.state]
        return (
            <li key={t.key} className={`kd-ticket kd-${t.state}${late ? ' kd-late' : ''}`}>
                <div className='kd-head'>
                    <strong>{t.table ? `Table ${t.table}` : t.salesPoint || 'Counter'}</strong>
                    <span className='kd-time' title='Minutes in this state'>{`${waited} min`}</span>
                </div>
                <small className='kd-sub'>{`${t.orderNumber}, ${who(t.handlerId)}${board.stations.length > 1 && !station ? `, ${t.station}` : ''}`}</small>
                {t.added ? <Tag tone='warn'>Added to since</Tag> : null}
                <ul className='kd-items'>
                    {t.items.map((i, at) => <li key={`${i.productId}-${at}`}><b>{i.quantity}</b> {i.name}{i.note ? <small className='kd-note'>{i.note}</small> : null}</li>)}
                </ul>
                {may.bump && next ? <Button variant={t.state === 'ready' ? 'primary' : undefined} disabled={busy === t.key} onClick={() => bump(t, next[0])}>{busy === t.key ? 'Moving...' : next[1]}</Button> : null}
            </li>
        )
    }

    return (
        <main className='ux kd'>
            <SectionHead
                title='Kitchen'
                description='Orders by station as they come in, recipes and what each dish costs, and wastage. Printed slips still print as before.'
                actions={<Button onClick={() => { loadBoard(); if (setup) loadSetup() }} disabled={!board}><IoRefresh /> Refresh</Button>}
            />
            {failed ? <LoadFailed onRetry={loadBoard}>{failed}</LoadFailed> : null}
            {problem && !form ? <div className='ux-message'><Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}

            <Tabs label='What to show' items={tabs} value={tab} onChange={setTab} />

            {!board && !failed ? <Card><Loading label='Loading the kitchen display' rows={5} /></Card> : null}

            {board && tab === 'display' ? (
                <>
                    {board.stations.length > 1 ? (
                        <div className='kd-stations' role='group' aria-label='Station'>
                            <Button variant={!station ? 'primary' : undefined} onClick={() => setStation('')}>All stations</Button>
                            {board.stations.map((s) => <Button key={s} variant={station === s ? 'primary' : undefined} onClick={() => setStation(s)}>{s}</Button>)}
                        </div>
                    ) : null}
                    {!may.bump ? <p className='ux-note'>You can watch the display. Moving tickets needs Use the kitchen display in Team Access.</p> : null}
                    <div className='kd-board'>
                        {COLUMNS.map(([state, label]) => {
                            const list = board.tickets.filter((t) => t.state === state)
                            return (
                                <section key={state} className='kd-column' aria-label={label}>
                                    <h3 className='ux-section'>{`${label} (${list.length})`}</h3>
                                    {list.length ? <ul className='kd-list'>{list.map(ticketCard)}</ul> : <Empty>Nothing here.</Empty>}
                                </section>
                            )
                        })}
                    </div>
                    <p className='ux-note'>{`${board.servedCount} served in the last 18 hours. A ticket is an order's dishes for one station. Dishes added to an order after it was moved bring it back to New.`}</p>
                </>
            ) : null}

            {board && tab === 'recipes' && may.recipes ? (
                !setup ? <Card><Loading label='Loading recipes' rows={5} /></Card> : setup.failed ? <LoadFailed onRetry={loadSetup}>{setup.failed}</LoadFailed> : (
                    <Card flush title='Recipes' description='What one portion uses. When a dish with a recipe is sold, its ingredients leave the place it is sold from, and the sale costs what they cost. Costs are today&apos;s average costs.' actions={<Button variant='primary' onClick={() => { setProblem(''); setForm({ kind: 'recipe', ingredients: [{ productId: '', quantity: '' }] }) }}><IoAdd /> New recipe</Button>}>
                        {setup.recipes.length ? (
                            <Paged rows={setup.recipes} label='recipes'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Dish</th><th>Ingredients for one portion</th><th className='is-num'>Portion cost</th>{expected.show ? <th className='is-num' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th className='is-num'>Price</th><th className='is-num'>Food cost</th><th>In use</th><th>Changed</th><th /></tr></thead>
                                        <tbody>
                                            {page.map((r) => (
                                                <tr key={r.productId}>
                                                    <td>{`${r.dishName} (${r.productId})`}</td>
                                                    <td><ul className='kd-ingredients'>{r.lines.map((l) => <li key={l.productId}>{`${l.quantity} x ${l.name} (${l.productId}), ${money(l.cost)}`}</li>)}</ul></td>
                                                    <td className='is-num'>{money(r.cost)}</td>
                                                    {expected.show ? <td className='is-num'>{money(r.lines.reduce((n, l) => n + expected.part(l.productId, l.cost), 0))}</td> : null}
                                                    <td className='is-num'>{money(r.price)}</td>
                                                    <td className='is-num'>{r.foodCostPct === null ? 'No price' : <Tag tone={r.foodCostPct > 40 ? 'warn' : 'good'}>{`${r.foodCostPct}%`}</Tag>}</td>
                                                    <td>{r.active ? 'Yes' : 'Stopped'}</td>
                                                    <td>{`${who(r.updatedBy)}${r.versions ? `, ${r.versions} earlier` : ''}`}</td>
                                                    <td className='kd-actions'>
                                                        <Button small onClick={() => { setProblem(''); setForm({ kind: 'recipe', productId: r.productId, notes: r.notes, editing: true, ingredients: r.lines.map((l) => ({ productId: l.productId, quantity: String(l.quantity) })) }) }}>Change</Button>
                                                        <Button small disabled={busy === 'kitchen/recipes/active'} onClick={() => save('kitchen/recipes/active', { productId: r.productId, active: !r.active }, loadSetup)}>{r.active ? 'Stop using' : 'Use again'}</Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty>No recipes yet. A dish without one is taken out of stock as the dish itself, as before.</Empty>}
                    </Card>
                )
            ) : null}

            {board && tab === 'stations' && may.recipes ? (
                !setup ? <Card><Loading label='Loading stations' rows={3} /></Card> : setup.failed ? <LoadFailed onRetry={loadSetup}>{setup.failed}</LoadFailed> : (
                    <Card title='Stations' description='Each station shows the dishes in the categories ticked for it. A dish in two stations&apos; categories shows on both.' actions={<Button onClick={() => { setProblem(''); setForm({ kind: 'stations', stations: setup.stations.map((s) => ({ ...s })) }) }}>Change stations</Button>}>
                        {setup.stationsFromStore ? <Notice tone='info' title='Not set yet'>Until stations are set, one Kitchen station shows the categories the kitchen store sells.</Notice> : null}
                        <ul className='kd-station-list'>{setup.stations.map((s) => <li key={s.name}><strong>{s.name}</strong>: {s.categories.length ? s.categories.join(', ') : 'No categories'}</li>)}</ul>
                    </Card>
                )
            ) : null}

            {board && tab === 'wastage' && may.wastage ? (
                <Card title='Wastage' description='Food spoiled, dropped or sent back. A dish with a recipe is written off as its ingredients. It goes to Inventory as a damage and loss note, with the same approvals.' actions={<Button variant='primary' onClick={() => { setProblem(''); setForm({ kind: 'waste', productId: '', quantity: '', location: 'kitchen', reason: 'Damaged', notes: '' }) }}><IoTrashOutline /> Record wastage</Button>}>
                    <p className='ux-note'>Notes sent from here start with Kitchen wastage, so they can be found in Inventory, Production, Damage and loss.</p>
                </Card>
            ) : null}

            {form ? <Forms expected={expected} form={form} setForm={setForm} products={products || []} byId={byId} places={(wrhs || []).map((w) => w.name).filter(Boolean)} categories={setup?.categories || []} busy={busy} problem={problem} save={save} ask={ask} setProblem={setProblem} onDone={() => { setForm(null); if (setup) loadSetup() }} /> : null}
        </main>
    )
}

/** The recipe, stations and wastage forms. */
const Forms = ({ expected, form, setForm, products, byId, places, categories, busy, problem, save, ask, setProblem, onDone }) => {
    const goods = products.filter((p) => !p.type || p.type === 'goods')
    const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })
    const shell = (title, label, submit, children, path) => (
        <Dialog wide title={title} onClose={() => { setProblem(''); setForm(null) }} onSubmit={submit} footer={(
            <>
                <Button onClick={() => { setProblem(''); setForm(null) }}>Cancel</Button>
                <Button type='submit' variant='primary' disabled={busy === path}>{busy === path ? 'Saving...' : label}</Button>
            </>
        )}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}
            <div className='kd-form'>{children}</div>
        </Dialog>
    )

    if (form.kind === 'recipe') {
        const rows = form.ingredients
        const setRow = (at, field) => (e) => setForm({ ...form, ingredients: rows.map((r, i) => (i === at ? { ...r, [field]: e.target.value } : r)) })
        const cost = rows.reduce((sum, r) => sum + (Number(r.quantity) || 0) * (Number(byId.get(r.productId)?.costPrice) || 0), 0)
        const notSure = rows.reduce((sum, r) => sum + expected.part(r.productId, (Number(r.quantity) || 0) * (Number(byId.get(r.productId)?.costPrice) || 0)), 0)
        const price = Number(byId.get(form.productId)?.salesPrice) || 0
        return shell(form.editing ? `Change the recipe for ${nameOf(byId.get(form.productId)) || form.productId}` : 'New recipe', 'Save recipe', () => save('kitchen/recipes/save', {
            productId: form.productId, notes: form.notes, ingredients: rows.filter((r) => r.productId).map((r) => ({ productId: r.productId, quantity: Number(r.quantity) })),
        }, onDone), (
            <>
                <Field label='Dish' wide>
                    <select value={form.productId || ''} onChange={set('productId')} disabled={form.editing} required>
                        <option value=''>Choose the dish</option>
                        {products.map((p) => <option key={p.i_d} value={p.i_d}>{nameOf(p)}</option>)}
                    </select>
                </Field>
                <h3 className='ux-section kd-wide'>Ingredients for one portion</h3>
                {rows.map((r, at) => (
                    <div className='kd-row kd-wide' key={at}>
                        <Field label={`Ingredient ${at + 1}`}>
                            <select value={r.productId} onChange={setRow(at, 'productId')}>
                                <option value=''>Choose</option>
                                {goods.filter((p) => p.i_d !== form.productId).map((p) => <option key={p.i_d} value={p.i_d}>{nameOf(p)}</option>)}
                            </select>
                        </Field>
                        <Field label='Quantity' hint={byId.get(r.productId)?.salesUom || ''}><input type='number' min='0' step='0.0001' value={r.quantity} onChange={setRow(at, 'quantity')} /></Field>
                        <Button small onClick={() => setForm({ ...form, ingredients: rows.length > 1 ? rows.filter((_, i) => i !== at) : [{ productId: '', quantity: '' }] })}>Remove</Button>
                    </div>
                ))}
                {rows.length < 50 ? <div className='kd-wide'><Button small onClick={() => setForm({ ...form, ingredients: [...rows, { productId: '', quantity: '' }] })}><IoAdd /> Add an ingredient</Button></div> : null}
                <Field label='Notes' wide><input value={form.notes || ''} maxLength={500} onChange={set('notes')} /></Field>
                <p className='ux-note kd-wide'>{`One portion costs about ${money(cost)}${price ? `, ${Math.round((cost / price) * 1000) / 10}% of its price of ${money(price)}` : ''}.${notSure ? ` ${money(notSure)} of it is expected, from goods with no vendor invoice yet.` : ''} An ingredient with its own recipe cannot be used; make it in Inventory, Production.`}</p>
            </>
        ), 'kitchen/recipes/save')
    }

    if (form.kind === 'stations') {
        const list = form.stations
        const setName = (at) => (e) => setForm({ ...form, stations: list.map((s, i) => (i === at ? { ...s, name: e.target.value } : s)) })
        const toggle = (at, category) => setForm({ ...form, stations: list.map((s, i) => (i === at ? { ...s, categories: s.categories.includes(category) ? s.categories.filter((c) => c !== category) : [...s.categories, category] } : s)) })
        return shell('Stations', 'Save stations', () => save('kitchen/stations/save', { stations: list }, onDone), (
            <>
                {list.map((s, at) => (
                    <fieldset className='kd-wide kd-fieldset' key={at}>
                        <legend>{s.name || `Station ${at + 1}`}</legend>
                        <Field label='Name'><input value={s.name} maxLength={40} onChange={setName(at)} required /></Field>
                        <div className='kd-checks' role='group' aria-label={`Categories for ${s.name || `station ${at + 1}`}`}>
                            {categories.map((c) => <label key={c}><input type='checkbox' checked={s.categories.includes(c)} onChange={() => toggle(at, c)} /> {c}</label>)}
                        </div>
                        {list.length > 1 ? <Button small onClick={() => setForm({ ...form, stations: list.filter((_, i) => i !== at) })}>Remove this station</Button> : null}
                    </fieldset>
                ))}
                {list.length < 20 ? <div className='kd-wide'><Button small onClick={() => setForm({ ...form, stations: [...list, { name: '', categories: [] }] })}><IoAdd /> Add a station</Button></div> : null}
            </>
        ), 'kitchen/stations/save')
    }

    // Wastage: a dish becomes its ingredients on the server, then the note
    // goes to Inventory, which checks the permission, the stock and the approvals.
    const send = async () => {
        setProblem('')
        const product = byId.get(form.productId)
        const quantity = Number(form.quantity)
        if (!product || !(quantity > 0)) { setProblem('Choose what was wasted and how much.'); return }
        const resp = await ask('wastage/lines', { productId: form.productId, quantity })
        if (!resp?.ok) { setProblem(resp?.mess || 'The wastage could not be worked out.'); return }
        const what = resp.recipe ? `${quantity} x ${nameOf(product)}, by its recipe` : `${quantity} x ${nameOf(product)}`
        await save('inventory/postDamage', {
            note: { location: form.location, reason: form.reason, postingDate: today(), notes: `Kitchen wastage: ${what}.${form.notes ? ` ${form.notes}` : ''}`.slice(0, 1000), ...(form.costLines?.length ? { costLines: form.costLines } : {}), lines: resp.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) },
        }, onDone)
    }
    return shell('Record wastage', 'Send the write-off', send, (
        <>
            <Field label='What was wasted' wide>
                <select value={form.productId} onChange={set('productId')} required>
                    <option value=''>Choose a dish or an ingredient</option>
                    {products.map((p) => <option key={p.i_d} value={p.i_d}>{nameOf(p)}</option>)}
                </select>
            </Field>
            <Field label='Quantity' hint='Portions of a dish, or the ingredient&apos;s own unit.'><input type='number' min='0' step='0.0001' value={form.quantity} onChange={set('quantity')} required /></Field>
            <Field label='Taken from'>
                <select value={form.location} onChange={set('location')}>{(places.length ? places : ['kitchen']).map((p) => <option key={p} value={p}>{p}</option>)}</select>
            </Field>
            <Field label='Why'>
                <select value={form.reason} onChange={set('reason')}>{REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select>
            </Field>
            <Field label='Notes' wide hint={form.reason === 'Other' ? 'Say what happened.' : 'Optional.'}><input value={form.notes} maxLength={800} onChange={set('notes')} required={form.reason === 'Other'} /></Field>
            <WastageCostLines value={form.costLines} onChange={(costLines) => setForm({ ...form, costLines })} />
        </>
    ), 'inventory/postDamage')
}

const WastageCostLines = (picker) => <CostLinePicker costs={useCostLines()} {...picker} />

export default withPlace(Kitchen)
