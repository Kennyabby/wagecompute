import { useEffect, useState } from 'react'
import { IoAdd, IoClose } from 'react-icons/io5'
import { Button, Card, Check, Field, Notice, Switch, TableRoom } from '../Shared/ui/kit'
import { QrImage } from './ProductPanel'
import { twoDp } from '../../Resources/twoDp'

const UnitsEditor = ({ snap, may, act, busy }) => {
    const [units, setUnits] = useState(() => (snap.units || []).map((u) => ({ ...u, multiple: String(u.multiple ?? 1) })))
    const [problem, setProblem] = useState('')
    const used = new Set((snap.products || []).flatMap((p) => [p.salesUom, p.purchaseUom]).filter(Boolean))
    const bases = units.filter((u) => u.type === 'base' && u.code)
    const set = (i, name, value) => setUnits((was) => was.map((u, j) => (j === i ? { ...u, [name]: value, ...(name === 'type' && value === 'base' ? { base: u.code, multiple: '1' } : {}) } : u)))
    const codes = units.map((u) => u.code.trim().toLowerCase()).filter(Boolean)
    const wrong = units.some((u) => !u.code.trim()) ? 'Every unit needs a code.' : new Set(codes).size !== codes.length ? 'Two units have the same code.' : units.some((u) => u.type === 'conversion' && (!u.base || !(Number(u.multiple) > 0))) ? 'A conversion needs its base unit and how many of it, above zero.' : ''
    const save = () => {
        setProblem('')
        act('inventory/saveUnits', { units: units.map((u) => ({ code: u.code.trim(), name: (u.name || '').trim(), type: u.type, base: u.type === 'base' ? u.code.trim() : u.base, multiple: u.type === 'base' ? 1 : Number(u.multiple) })) }, 'The units could not be saved.', null, setProblem)
    }
    return (
        <Card title='Units of measure' description='A base unit is counted as it is. A conversion is a number of a base unit, such as a box of 12 pieces.' actions={may.products ? <Button variant='primary' small disabled={busy || !!wrong} onClick={save}>Save the units</Button> : null}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <TableRoom>
                <table className='ux-table inv-grid'>
                    <thead><tr><th>Code</th><th>Name</th><th>Kind</th><th>Of</th><th className='is-number'>How many</th><th>Used</th><th /></tr></thead>
                    <tbody>{units.map((u, i) => (
                        <tr key={i}>
                            <td><input className='inv-code' value={u.code} maxLength={20} disabled={!may.products || used.has(u.code)} aria-label='Code' onChange={(event) => set(i, 'code', event.target.value)} /></td>
                            <td><input className='inv-name' value={u.name || ''} maxLength={60} disabled={!may.products} aria-label='Name' onChange={(event) => set(i, 'name', event.target.value)} /></td>
                            <td><select value={u.type} disabled={!may.products} aria-label='Kind' onChange={(event) => set(i, 'type', event.target.value)}><option value='base'>Base</option><option value='conversion'>Conversion</option></select></td>
                            <td>{u.type === 'conversion' ? <select value={u.base || ''} disabled={!may.products} aria-label='Base unit' onChange={(event) => set(i, 'base', event.target.value)}><option value=''>Choose</option>{bases.filter((b) => b.code !== u.code).map((b) => <option key={b.code} value={b.code}>{b.name || b.code}</option>)}</select> : <span className='ux-muted'>Itself</span>}</td>
                            <td className='is-number'>{u.type === 'conversion' ? <input className='inv-num' type='number' min='0' step='any' value={twoDp(u.multiple)} disabled={!may.products} aria-label='How many' onChange={(event) => set(i, 'multiple', event.target.value)} /> : '1'}</td>
                            <td>{used.has(u.code) ? 'By products' : '-'}</td>
                            <td>{may.products && !used.has(u.code) ? <Button iconOnly small variant='quiet' aria-label={`Remove ${u.code || 'unit'}`} onClick={() => setUnits((was) => was.filter((_, j) => j !== i))}><IoClose /></Button> : null}</td>
                        </tr>
                    ))}</tbody>
                </table>
            </TableRoom>
            {may.products ? <Button small onClick={() => setUnits((was) => [...was, { code: '', name: '', type: 'conversion', base: bases[0]?.code || '', multiple: '' }])}><IoAdd /> Add a unit</Button> : null}
            {wrong ? <p className='inv-error' role='alert'>{wrong}</p> : null}
            {!may.products ? <p className='ux-note'>Changing units needs the Edit product details permission.</p> : <p className='ux-note'>A unit in use by a product cannot be renamed or removed. Change the product first.</p>}
        </Card>
    )
}

export const ControlCard = ({ fit, snap, ask, act, busy }) => {
    const start = snap.control || {}
    const [form, setForm] = useState({ expiryTracking: !!start.expiryTracking, fefo: !!start.fefo, expiryWarnDays: String(start.expiryWarnDays || 30), alertEmails: !!start.alertEmails, recipients: start.recipients || [], menuAddress: start.menuAddress || '' })
    const [people, setPeople] = useState(null)
    const [problem, setProblem] = useState('')
    useEffect(() => {
        ask('getDocsDetails', { collection: 'Profile', prop: { verified: true } }).then((resp) => {
            const list = Array.isArray(resp?.record) ? resp.record : []
            // Only people who can see Inventory may get stock alerts; the server checks again.
            // Same rule as stockRules canSeeStock on the server.
            setPeople(list.filter((p) => p.enableLogin !== false && (p.status === 'admin' || p.access === 'admin' || (p.permissions || []).some((x) => x === 'inventory' || x === 'all'))))
        })
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const flip = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.checked, ...(name === 'expiryTracking' && !event.target.checked ? { fefo: false } : {}) }))
    const days = Number(form.expiryWarnDays)
    const wrong = !(days >= 1 && days <= 365) ? 'Warn between 1 and 365 days before expiry.' : form.alertEmails && !form.recipients.length ? 'Choose who gets the daily alert.' : form.menuAddress && !/^https:\/\//i.test(form.menuAddress) ? 'The menu address must start with https://.' : ''
    const save = () => { setProblem(''); act('inventory/saveStockControl', { control: { ...form, expiryWarnDays: days } }, 'The settings could not be saved.', null, setProblem) }
    return (
        <Card title='Stock control' description='Admins only. Everything here is off until it is turned on.' actions={<Button variant='primary' small disabled={busy || !!wrong} onClick={save}>Save the settings</Button>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <div className='inv-switches'>
                <Switch label='Track expiry dates' hint='Purchase receiving asks for an expiry date and batch number on each line.' checked={form.expiryTracking} onChange={flip('expiryTracking')} />
                <Switch label='Allow first expiring, first out' hint='Products can then be set to send out the stock that expires first.' checked={form.fefo} disabled={!form.expiryTracking} onChange={flip('fefo')} />
                <Field label='Warn this many days before expiry'><input type='number' min='1' max='365' value={twoDp(form.expiryWarnDays)} disabled={!form.expiryTracking} onChange={(event) => setForm((was) => ({ ...was, expiryWarnDays: event.target.value }))} /></Field>
                <Switch label='Email a daily stock alert' hint='Once a day: what is low, out, or expiring. Sent only when there is something to say.' checked={form.alertEmails} onChange={flip('alertEmails')} />
            </div>
            {form.alertEmails ? (
                <fieldset className='inv-people'>
                    <legend className='ux-label'>Who gets it</legend>
                    {people === null ? <p className='ux-note'>Loading people...</p> : people.length ? people.map((p) => (
                        <Check key={p.emailid} label={p.name && p.name !== p.emailid ? `${p.name} (${p.emailid})` : p.emailid} checked={form.recipients.includes(p.emailid)} onChange={(event) => setForm((was) => ({ ...was, recipients: event.target.checked ? [...was.recipients, p.emailid] : was.recipients.filter((r) => r !== p.emailid) }))} />
                    )) : <p className='ux-note'>Nobody else can see Inventory yet.</p>}
                </fieldset>
            ) : null}
            {fit.part('product:menu') || start.menuAddress ? <Field label='Public menu address' hint='Where customers see the menu, such as https://menu.example.com. Product and menu QR codes appear once it is set.' wide>
                <input value={form.menuAddress} maxLength={200} placeholder='https://' onChange={(event) => setForm((was) => ({ ...was, menuAddress: event.target.value.trim() }))} />
            </Field> : null}
            {wrong ? <p className='inv-error' role='alert'>{wrong}</p> : null}
            {start.menuAddress ? (
                <div className='inv-qrs'>
                    <QrImage text={`${start.menuAddress}/menu?inStockOnly=true&priceType=normal`} label='Menu' />
                    <QrImage text={`${start.menuAddress}/menu?inStockOnly=true&priceType=vip`} label='VIP menu' />
                </div>
            ) : null}
        </Card>
    )
}

const UnitsTab = ({ fit, snap, may, ask, act, busy, settingsLink }) => (
    <div className='inv-stack'>
        <UnitsEditor key={(snap.units || []).map((u) => u.code).join()} snap={snap} may={may} act={act} busy={busy} />
        {may.admin ? <ControlCard fit={fit} key={JSON.stringify(snap.control)} snap={snap} ask={ask} act={act} busy={busy} /> : (
            <Card title='Stock control'>
                <p className='ux-note'>Expiry tracking: {snap.control?.expiryTracking ? 'on' : 'off'}. Daily alert emails: {snap.control?.alertEmails ? 'on' : 'off'}. A workspace admin changes these.</p>
            </Card>
        )}
        <Card title='Places and categories' description='Places, whether each sells or receives purchases, and product categories live in Settings.' actions={settingsLink ? <Button small onClick={settingsLink}>Open Settings</Button> : null}>
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Place</th><th>Sells</th><th>Receives purchases</th><th>Categories</th></tr></thead>
                    <tbody>{(snap.places || []).map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.sales ? 'Yes' : 'No'}</td><td>{p.buys ? 'Yes' : 'No'}</td><td>{(p.categories || []).join(', ') || 'Any'}</td></tr>)}</tbody>
                </table>
            </TableRoom>
        </Card>
    </div>
)

export default UnitsTab
