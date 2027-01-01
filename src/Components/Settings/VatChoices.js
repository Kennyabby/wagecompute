import { useContext, useEffect, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { VAT_SHORT } from '../../Resources/vatRules'
import { Button, Card, Dialog, Field, LoadFailed, Loading, Notice, Paged, SearchBox, TableRoom, Tag } from '../Shared/ui/kit'
import { VatSelect } from '../Shared/vat'

const KINDS = [
    { key: 'accounts', title: 'Expense accounts', one: 'account', many: 'accounts', without: 'Without a choice, an account follows the usual answers under Purchases and VAT claimed back.', own: 'the account itself in Journals, Chart of accounts' },
    { key: 'products', title: 'Products', one: 'product', many: 'products', without: 'Without a choice, a product counts as VAT inclusive.', own: 'the product itself in Inventory' },
    { key: 'customers', title: 'Customers', one: 'customer', many: 'customers', without: 'Without a choice, a customer is charged as each product is set.', own: 'the customer itself in Customers and Vendors' },
    { key: 'vendors', title: 'Vendors', one: 'vendor', many: 'vendors', without: 'Without a choice, a vendor charges as each product or account is set.', own: 'the vendor itself in Customers and Vendors' },
]
const PARTNER = [['product', 'As each item is set']]
const words = (type) => (type === 'product' ? PARTNER[0][1] : VAT_SHORT[type] || 'Not chosen')
const count = (n, kind) => `${n.toLocaleString()} ${n === 1 ? kind.one : kind.many}`
const unset = (rows) => (rows || []).filter((row) => !row.vatType)
const asSuggested = (rows) => Object.fromEntries(rows.map((row) => [row.key, row.suggested.vatType]))

/** One list: every account, product, customer or vendor with its choice. Nothing is saved until Save. */
const ChoiceList = ({ kind, rows, suggest, busy, problem, onSave, onClose }) => {
    const [draft, setDraft] = useState(() => (suggest ? asSuggested(unset(rows)) : {}))
    const [search, setSearch] = useState('')
    const [show, setShow] = useState(suggest ? 'changed' : 'all')
    const partner = kind.key === 'customers' || kind.key === 'vendors'
    const changed = rows.filter((row) => draft[row.key] !== undefined && draft[row.key] !== row.vatType)
    const shown = useMemo(() => {
        const typed = search.trim().toLowerCase()
        return rows.filter((row) => (!typed || `${row.name} ${row.code} ${row.group}`.toLowerCase().includes(typed))
            // Held to what was changed or unset when the list opened, so a row
            // does not vanish while its own answer is being picked.
            && (show === 'all' || (show === 'unset' ? !row.vatType : show === 'changed' ? draft[row.key] !== undefined : row.vatType && row.vatType !== row.suggested.vatType)))
    }, [rows, search, show, draft])
    // Only an account can go back to having no choice: a product, a customer or
    // a vendor must always say one, so Not chosen there undoes the change.
    const pickOne = (row, type) => setDraft((was) => {
        const next = { ...was, [row.key]: type }
        if (!type && kind.key !== 'accounts') delete next[row.key]
        return next
    })
    const put = (list, pick) => setDraft((was) => ({ ...was, ...Object.fromEntries(list.map((row) => [row.key, pick(row)])) }))

    return (
        <Dialog
            wide
            className='settings-vat-list'
            title={`VAT on ${kind.title.toLowerCase()}`}
            onClose={() => { if (!busy) onClose() }}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy || !changed.length} onClick={() => onSave(changed.map((row) => ({ key: row.key, was: row.vatType, vatType: draft[row.key], vatCode: row.vatCode })))}>{busy ? 'Saving...' : changed.length ? `Save ${count(changed.length, kind)}` : 'Nothing to save'}</Button></>}
        >
            <p className='ux-note'>{suggest ? 'These suggestions follow the Nigeria Tax Act and are read from the names, so look through them before saving. ' : ''}The same choice shows on {kind.own}. {kind.without}</p>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            <div className='settings-vat-tools'>
                <SearchBox label={`Search ${kind.many}`} placeholder='Name or code' value={search} onChange={(event) => setSearch(event.target.value)} />
                <Field label='Show'>
                    <select value={show} onChange={(event) => setShow(event.target.value)}>
                        <option value='all'>All of them</option>
                        <option value='unset'>Not chosen yet</option>
                        <option value='changed'>Changed in this list</option>
                        <option value='differs'>Different from the suggestion</option>
                    </select>
                </Field>
                <VatSelect label={`Set all ${shown.length.toLocaleString()} shown to`} first='Choose' extra={partner ? PARTNER : []} disabled={busy || !shown.length} onChange={(type) => { if (type) put(shown, () => type) }} />
                <Button disabled={busy || !shown.length} onClick={() => put(shown, (row) => row.suggested.vatType)}>Use suggestions for those shown</Button>
                {Object.keys(draft).length ? <Button variant='quiet' disabled={busy} onClick={() => { setDraft({}); setShow('all') }}>Undo changes</Button> : null}
            </div>
            {shown.length ? (
                <Paged rows={shown} label={kind.many} size={20} sizes={[50, 100]} resetKey={`${search}|${show}`}>{(page) => (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Code</th><th>Name</th><th>{kind.key === 'accounts' ? 'Section' : kind.key === 'products' ? 'Category' : 'Type'}</th><th>VAT</th><th>Suggested</th></tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key}>
                                    <td data-label='Code' className='ux-id'>{row.code}</td>
                                    <td data-label='Name'>{row.name}</td>
                                    <td data-label='Group'>{row.group}</td>
                                    <td data-label='VAT'>
                                        <VatSelect bare ariaLabel={`VAT for ${row.name}`} value={draft[row.key] ?? row.vatType} first='Not chosen' extra={partner ? PARTNER : []} disabled={busy} onChange={(type) => pickOne(row, type)} />
                                        {row.purchaseVatType ? <div className='ux-muted'>Bought as {words(row.purchaseVatType)}, set on the product</div> : null}
                                    </td>
                                    <td data-label='Suggested'>{words(row.suggested.vatType)}{row.suggested.why ? <div className='ux-muted'>{row.suggested.why}</div> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}</Paged>
            ) : <p className='ux-note'>{rows.length ? 'Nothing matches. Change the search or what is shown.' : `There are no ${kind.many} yet.`}</p>}
        </Dialog>
    )
}

/**
 * Sets the VAT of many accounts, products, customers and vendors at once
 * (wageserver Vat/vatChoices.js, admin only). Each choice is stored on its own
 * record, which is the one its own page shows, so the two always agree.
 */
const VatChoices = () => {
    const { fetchServer, server, company, getChartOfAccounts, getProducts, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const [lists, setLists] = useState({})
    const [failed, setFailed] = useState('')
    const [open, setOpen] = useState(null)
    const [asking, setAsking] = useState(false)
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const ask = (path, body) => Promise.resolve(fetchServer('POST', body, `vat/choices/${path}`, server)).catch(() => null)
    const load = async (keys = KINDS.map((kind) => kind.key)) => {
        const found = await Promise.all(keys.map((kind) => ask('list', { kind })))
        const bad = found.find((resp) => !Array.isArray(resp?.rows))
        if (found.some((resp) => !Array.isArray(resp?.rows))) { setFailed(bad?.mess || 'The lists could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setLists((was) => ({ ...was, ...Object.fromEntries(keys.map((key, index) => [key, found[index].rows])) }))
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const refresh = (key) => {
        if (key === 'accounts' && getChartOfAccounts) getChartOfAccounts(company)
        if (key === 'products' && getProducts) getProducts(company)
    }
    const say = (words_) => { setAlertState('success'); setAlert(words_); setAlertTimeout(6000) }
    const save = async (key, rows) => {
        setBusy(true); setProblem('')
        const resp = await ask('save', { kind: key, rows })
        setBusy(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'The choices were not saved. Check the connection and try again.'); return }
        say(resp.mess); setOpen(null); refresh(key); load([key])
    }
    const waiting = KINDS.map((kind) => ({ kind, rows: unset(lists[kind.key]) })).filter((entry) => entry.rows.length)
    const saveAll = async () => {
        setBusy(true); setProblem('')
        const done = []
        for (const { kind, rows } of waiting) {
            // One after the other, so a failure says exactly what was saved before it.
            // eslint-disable-next-line no-await-in-loop
            const resp = await ask('save', { kind: kind.key, rows: rows.map((row) => ({ key: row.key, was: '', vatType: row.suggested.vatType, vatCode: row.vatCode })) })
            if (!resp?.ok) {
                setBusy(false); load()
                setProblem(`${kind.title} were not saved. ${resp?.mess || 'Check the connection and try again.'}${done.length ? ` Saved before that: ${done.join(', ')}.` : ''}`)
                return
            }
            done.push(count(resp.changed, kind)); refresh(kind.key)
        }
        setBusy(false); setAsking(false); load()
        say(`VAT set on ${done.join(', ')}. Open any list to look through it.`)
    }
    const loaded = KINDS.every((kind) => lists[kind.key])

    return (
        <Card
            className='settings-gap'
            title='Set VAT on many at once'
            description='Every expense account, product, customer and vendor keeps one VAT choice. Change it here or on its own page: both show the same one.'
            actions={loaded && waiting.length ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); setAsking(true) }}>Set up everything for me</Button> : null}
        >
            {failed ? <LoadFailed onRetry={() => load()}>{failed}</LoadFailed> : !loaded ? <Loading label='Loading the lists' rows={4} /> : (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>List</th><th>Chosen</th><th>Actions</th></tr></thead>
                        <tbody>{KINDS.map((kind) => {
                            const rows = lists[kind.key]
                            const left = unset(rows).length
                            return (
                                <tr key={kind.key}>
                                    <td data-label='List'>{kind.title}</td>
                                    <td data-label='Chosen'>{!rows.length ? <span className='ux-muted'>None yet</span> : left ? <Tag tone='warn'>{`${left.toLocaleString()} of ${rows.length.toLocaleString()} not chosen`}</Tag> : <Tag tone='good'>{`All ${rows.length.toLocaleString()} chosen`}</Tag>}</td>
                                    <td data-label='Actions'>
                                        <div className='settings-vat-actions'>
                                            {left ? <Button small disabled={busy} aria-label={`Set up ${kind.title.toLowerCase()} for me`} onClick={() => { setProblem(''); setOpen({ kind, suggest: true }) }}>Set them up for me</Button> : null}
                                            {rows.length ? <Button small variant='quiet' disabled={busy} aria-label={`Open the list of ${kind.many}`} onClick={() => { setProblem(''); setOpen({ kind, suggest: false }) }}>Open the list</Button> : null}
                                        </div>
                                    </td>
                                </tr>
                            )
                        })}</tbody>
                    </table>
                </TableRoom>
            )}
            {open ? <ChoiceList kind={open.kind} rows={lists[open.kind.key]} suggest={open.suggest} busy={busy} problem={problem} onSave={(rows) => save(open.kind.key, rows)} onClose={() => setOpen(null)} /> : null}
            {asking ? (
                <Dialog title='Set up VAT on everything not chosen yet?' onClose={() => { if (!busy) setAsking(false) }} footer={<><Button disabled={busy} onClick={() => setAsking(false)}>Cancel</Button><Button variant='primary' disabled={busy || !waiting.length} onClick={saveAll}>{busy ? 'Saving...' : 'Set them up'}</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not finished'><span role='alert'>{problem}</span></Notice></div> : null}
                    <p>The Nigeria Tax Act lists are matched to the names. Choices already made are kept.</p>
                    <ul className='settings-vat-plan'>{waiting.map(({ kind, rows }) => {
                        const tally = rows.reduce((sum, row) => ({ ...sum, [row.suggested.vatType]: (sum[row.suggested.vatType] || 0) + 1 }), {})
                        return <li key={kind.key}><strong>{count(rows.length, kind)}</strong>: {Object.entries(tally).map(([type, n]) => `${n.toLocaleString()} ${words(type).toLowerCase()}`).join(', ')}</li>
                    })}</ul>
                    <p className='ux-note'>A name does not always say enough. Look through each list afterwards, and have your accountant confirm anything unusual.</p>
                </Dialog>
            ) : null}
        </Card>
    )
}

export default VatChoices
