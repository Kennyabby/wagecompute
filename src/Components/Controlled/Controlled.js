import { useContext, useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SectionHead, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { generatePDF } from '../../utils/exportUtils'
import './Controlled.css'

const dayOf = (offset = 0) => {
    const d = new Date(Date.now() + offset * 864e5)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const qty = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 4 })

const HERE = 'Controlled products'

const Controlled = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, products, getProducts, company, companyRecord, centralCompany } = useContext(ContextProvider)
    const ask = (path, body = {}) => fetchServer('POST', body, `controlled/${path}`, server)
    const who = useWho()
    const linkTo = useModuleLink()

    const [tab, setTab] = useKept('tab', 'register')
    const [range, setRange] = useKept('range', { from: dayOf(-30), to: dayOf(), productId: '', registerClass: '' })
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [register, setRegister] = useState(null)
    const [form, setForm] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)

    const load = async () => {
        const resp = await ask('overview')
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Controlled products could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
    }
    const loadRegister = async (next = range) => {
        setRegister(null)
        const resp = await ask('register', next)
        setRegister(resp?.ok ? resp : { failed: resp?.mess || 'The register could not be loaded.' })
    }
    useEffect(() => { load(); loadRegister() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (form?.kind === 'mark' && !(products || []).length && getProducts) getProducts(company) }, [form]) // eslint-disable-line react-hooks/exhaustive-deps

    const may = data?.may || {}
    const save = async (path, body) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return }
        setAlertState('success'); setAlert(resp.mess || 'Saved.'); setAlertTimeout(3500)
        setForm(null)
        await load()
        loadRegister()
    }

    const pdf = async () => {
        if (!register?.rows?.length) return
        const rows = register.rows.map((r) => ({
            date: r.postingDate, product: r.product, cls: r.registerClass, movement: r.movement, place: r.place,
            quantity: qty(r.quantity), balance: qty(r.balance), by: who(r.by), document: r.document || '-', rx: r.reference || '-', prescriber: r.prescriber || '-',
        }))
        const companyInfo = {
            name: companyRecord?.name || company || 'Company', address: companyRecord?.address || '', phone: companyRecord?.phone || companyRecord?.mobile || '',
            email: companyRecord?.email || companyRecord?.emailid || '', logoUrl: centralCompany?.logoUrl || null,
        }
        const saved = await generatePDF(rows, [
            { name: 'Date', reference: 'date' }, { name: 'Product', reference: 'product' }, { name: 'Class', reference: 'cls' },
            { name: 'Movement', reference: 'movement' }, { name: 'Place', reference: 'place' },
            { name: 'Quantity', reference: 'quantity', numeric: true }, { name: 'Balance', reference: 'balance', numeric: true },
            { name: 'By', reference: 'by' }, { name: 'Document', reference: 'document' }, { name: 'Prescription', reference: 'rx' }, { name: 'Prescriber', reference: 'prescriber' },
        ], companyInfo, `${register.from} to ${register.to}`, 'Controlled register', {
            ...(range.registerClass ? { Class: range.registerClass } : {}),
            ...(range.productId ? { Product: data.products.find((p) => p.productId === range.productId)?.name || range.productId } : {}),
        })
        if (saved !== false) { setAlertState('success'); setAlert('Register downloaded.'); setAlertTimeout(3000) }
    }

    const docLink = (r) => {
        if (!r.document) return '-'
        const go = r.opens === 'pos' ? linkTo('pos', { openGlSource: `Orders:${r.document}`, openGlDate: r.postingDate }, HERE)
            : r.opens === 'sales' ? linkTo('business-partners', { doc: r.document }, HERE)
                : r.opens === 'purchase' ? linkTo('purchase', { purchase: r.document }, HERE) : null
        return go ? <button type='button' className='ux-row-button ctl-inline' onClick={go}>{r.document}</button> : r.document
    }

    const tabs = [
        { key: 'register', label: 'Register' },
        { key: 'products', label: 'Controlled products' },
        ...(may.manage ? [{ key: 'classes', label: 'Classes' }] : []),
        { key: 'changes', label: 'Changes' },
    ]

    return (
        <main className='ux ctl'>
            <SectionHead
                title='Controlled products'
                description='Products sold only with a prescription, and the register of every movement. Selling one at the till needs Sell controlled products and the prescription number and prescriber.'
                actions={<Button onClick={() => { load(); loadRegister() }} disabled={!data}><IoRefresh /> Refresh</Button>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            <Tabs label='What to show' items={tabs} value={tab} onChange={setTab} />
            {!data && !failed ? <Card><Loading label='Loading controlled products' rows={4} /></Card> : null}

            {data && tab === 'register' ? (
                <Card flush title='Controlled register' description='Every stock movement of the controlled products in the dates, oldest first, with the balance after each.' actions={<Button onClick={pdf} disabled={!register?.rows?.length}><IoDownloadOutline /> Register PDF</Button>}>
                    <form className='ctl-filters' onSubmit={(e) => { e.preventDefault(); loadRegister() }}>
                        <Field label='From'><input type='date' value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
                        <Field label='To'><input type='date' value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
                        <Field label='Class'>
                            <select value={range.registerClass} onChange={(e) => setRange({ ...range, registerClass: e.target.value })}>
                                <option value=''>Every class</option>
                                {data.classes.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </Field>
                        <Field label='Product'>
                            <select value={range.productId} onChange={(e) => setRange({ ...range, productId: e.target.value })}>
                                <option value=''>Every controlled product</option>
                                {data.products.map((p) => <option key={p.productId} value={p.productId}>{`${p.name} (${p.productId})`}</option>)}
                            </select>
                        </Field>
                        <Button type='submit' variant='primary'>Show these dates</Button>
                    </form>
                    {!register ? <Loading label='Loading the register' rows={5} /> : register.failed ? <LoadFailed onRetry={() => loadRegister()}>{register.failed}</LoadFailed> : register.rows.length ? (
                        <>
                            {register.cut ? <Notice tone='warn' title='More than 5,000 movements'>Only the first 5,000 are shown. Choose fewer dates or one product.</Notice> : null}
                            <Paged rows={register.rows} label='movements'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Date</th><th>Product</th><th>Movement</th><th>Place</th><th className='is-num'>Quantity</th><th className='is-num'>Balance</th><th>By</th><th>Document</th><th>Prescription</th><th>Prescriber</th></tr></thead>
                                        <tbody>
                                            {page.map((r) => (
                                                <tr key={r._id}>
                                                    <td>{r.postingDate}</td>
                                                    <td>{r.product}<small className='ctl-sub'>{r.registerClass}</small></td>
                                                    <td>{r.movement}</td>
                                                    <td>{r.place}</td>
                                                    <td className='is-num'>{qty(r.quantity)}</td>
                                                    <td className='is-num'>{qty(r.balance)}</td>
                                                    <td>{who(r.by)}{r.approvedBy && r.approvedBy !== r.by ? <small className='ctl-sub'>{`Approved by ${who(r.approvedBy)}`}</small> : null}</td>
                                                    <td>{docLink(r)}</td>
                                                    <td>{r.reference || '-'}</td>
                                                    <td>{r.prescriber || '-'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                            <ul className='ctl-closing'>{register.products.map((p) => <li key={p.productId}>{`${p.name} (${p.productId}): ${qty(p.closing)} at the end`}</li>)}</ul>
                        </>
                    ) : <Empty>No movements of controlled products in these dates.</Empty>}
                </Card>
            ) : null}

            {data && tab === 'products' ? (
                <Card flush title='Controlled products' description='Only these ask for a prescription at the till. Marks are set here, never on the product form.' actions={may.manage ? <Button variant='primary' disabled={!data.classes.length} onClick={() => { setProblem(''); setForm({ kind: 'mark', productId: '', registerClass: data.classes[0] || '', reason: '' }) }}><IoAdd /> Mark a product</Button> : null}>
                    {may.manage && !data.classes.length ? <div className='ux-message'><Notice tone='warn' title='No classes yet'>Add the register classes on the Classes tab first.</Notice></div> : null}
                    {data.products.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Class</th><th /></tr></thead>
                                <tbody>
                                    {data.products.map((p) => (
                                        <tr key={p.productId}>
                                            <td>{`${p.name} (${p.productId})`}</td>
                                            <td><Tag>{p.registerClass || 'No class'}</Tag></td>
                                            <td className='ctl-actions'>{may.manage ? <Button small onClick={() => { setProblem(''); setForm({ kind: 'unmark', productId: p.productId, name: p.name, reason: '' }) }}>Remove the mark</Button> : null}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No product is controlled yet.</Empty>}
                </Card>
            ) : null}

            {data && tab === 'classes' && may.manage ? (
                <Card title='Register classes' description='The classes the register is kept by, such as Schedule 2. A class still on a product cannot be removed.' actions={<Button onClick={() => { setProblem(''); setForm({ kind: 'classes', classes: data.classes.length ? [...data.classes] : [''] }) }}>Change classes</Button>}>
                    {data.classes.length ? <ul className='ctl-list'>{data.classes.map((c) => <li key={c}>{c}</li>)}</ul> : <Empty>No classes yet.</Empty>}
                </Card>
            ) : null}

            {data && tab === 'changes' ? (
                <Card flush title='Changes' description='Every mark set or removed, and every change to the classes, with who and why. Nothing is deleted.'>
                    {data.changes.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>When</th><th>By</th><th>What</th><th>Why</th></tr></thead>
                                <tbody>
                                    {data.changes.map((c) => (
                                        <tr key={c._id}>
                                            <td>{when(c.at)}</td>
                                            <td>{who(c.by)}</td>
                                            <td>{c.kind === 'classes' ? `Classes: ${(c.to || []).join(', ') || 'none'}` : `${c.productName} (${c.productId}): ${c.to?.controlled ? `controlled, ${c.to.registerClass}` : 'not controlled'}`}</td>
                                            <td>{c.reason || '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No changes yet.</Empty>}
                </Card>
            ) : null}

            {form ? (
                <Dialog
                    title={form.kind === 'mark' ? 'Mark a product as controlled' : form.kind === 'unmark' ? `Remove the mark from ${form.name} (${form.productId})` : 'Register classes'}
                    onClose={() => { setProblem(''); setForm(null) }}
                    onSubmit={() => (form.kind === 'classes'
                        ? save('classes/save', { classes: form.classes.map((c) => c.trim()).filter(Boolean) })
                        : save('products/set', { productId: form.productId, controlled: form.kind === 'mark', registerClass: form.registerClass, reason: form.reason }))}
                    footer={(
                        <>
                            <Button onClick={() => { setProblem(''); setForm(null) }}>Cancel</Button>
                            <Button type='submit' variant='primary' disabled={busy}>{busy ? 'Saving...' : form.kind === 'mark' ? 'Mark as controlled' : form.kind === 'unmark' ? 'Remove the mark' : 'Save classes'}</Button>
                        </>
                    )}
                >
                    {problem ? <div className='ux-message'><Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}
                    {form.kind === 'mark' ? (
                        <>
                            <Field label='Product'>
                                <select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} required>
                                    <option value=''>Choose the product</option>
                                    {(products || []).filter((p) => (!p.type || p.type === 'goods') && !data.products.some((c) => c.productId === p.i_d)).map((p) => <option key={p.i_d} value={p.i_d}>{`${p.name} (${p.i_d})`}</option>)}
                                </select>
                            </Field>
                            <Field label='Register class'>
                                <select value={form.registerClass} onChange={(e) => setForm({ ...form, registerClass: e.target.value })}>{data.classes.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                            </Field>
                        </>
                    ) : null}
                    {form.kind !== 'classes' ? <Field label='Why' hint='Kept with the change.'><input value={form.reason} maxLength={300} onChange={(e) => setForm({ ...form, reason: e.target.value })} required /></Field> : (
                        <>
                            {form.classes.map((c, at) => (
                                <div className='ctl-row' key={at}>
                                    <Field label={`Class ${at + 1}`}><input value={c} maxLength={60} onChange={(e) => setForm({ ...form, classes: form.classes.map((x, i) => (i === at ? e.target.value : x)) })} /></Field>
                                    <Button small onClick={() => setForm({ ...form, classes: form.classes.length > 1 ? form.classes.filter((_, i) => i !== at) : [''] })}>Remove</Button>
                                </div>
                            ))}
                            {form.classes.length < 30 ? <Button small onClick={() => setForm({ ...form, classes: [...form.classes, ''] })}><IoAdd /> Add a class</Button> : null}
                        </>
                    )}
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(Controlled)
