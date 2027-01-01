import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoTrashOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { fitsIndustry } from '../Shared/industryFit'
import { countOf, money } from '../Attendance/attendanceFields'
import { generatePDF } from '../../utils/exportUtils'
import './PriceLists.css'

/**
 * Price lists and promotions (server: wageserver UserModule/PriceLists/priceLists.js).
 *
 * Lists set prices for customers, customer groups or sales points, for the
 * till, Sales documents or both. Promotions run at the till. Each button here
 * shows only to those whose Team Access allows it, and the server checks the
 * same permission on every request. Nothing is deleted: lists are archived,
 * promotions ended, and a line taken off a list is kept on record.
 */
const HERE = 'Price lists'
const SCOPE_WORDS = { customer: 'Customers', group: 'Customer groups', salesPoint: 'Sales points' }
const CHANNEL_WORDS = { pos: 'Till', sales: 'Sales documents' }
const KIND_WORDS = { buy_get: 'Buy and get', category_percent: 'Percentage off a category', timed_price: 'Timed price' }
const DAY_WORDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const REQUEST_STATES = {
    requested: { label: 'Waiting', tone: 'warn' },
    approved: { label: 'Approved', tone: 'good' },
    rejected: { label: 'Turned down', tone: 'bad' },
    withdrawn: { label: 'Withdrawn', tone: '' },
    replaced: { label: 'Replaced by a newer save', tone: '' },
}
const DOC_WORDS = { quote: 'Quote', order: 'Sales order' }
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const datesOf = (record) => (record.startsOn || record.endsOn ? `${record.startsOn || 'Now'} to ${record.endsOn || 'no end'}` : 'Always')
const EMPTY_LIST = { name: '', scope: 'salesPoint', channels: ['pos'], customerIds: [], groupIds: [], salesPoints: [], startsOn: '', endsOn: '', notes: '', lines: [] }
const EMPTY_PROMO = { name: '', kind: 'category_percent', channels: ['pos'], salesPoints: [], startsOn: '', endsOn: '', days: [], fromTime: '', toTime: '', productId: '', price: '', category: '', percent: '', buyProductId: '', buyQty: '1', getProductId: '', getQty: '1', getPercent: '100' }

export const promoText = (promo) => {
    if (promo.kind === 'timed_price') return `${promo.productName || promo.productId} at ${money(promo.price)}`
    if (promo.kind === 'category_percent') return `${promo.percent}% off ${promo.category}`
    const off = Number(promo.getPercent || 100) >= 100 ? 'free' : `${promo.getPercent}% off`
    return `Buy ${promo.buyQty} ${promo.buyProductName || promo.buyProductId}, get ${promo.getQty} ${promo.getProductName || promo.getProductId} ${off}`
}
const promoWhen = (promo) => {
    const parts = [datesOf(promo)]
    if ((promo.days || []).length) parts.push(promo.days.map((d) => DAY_WORDS[d]).join(', '))
    if (promo.fromTime) parts.push(`${promo.fromTime} to ${promo.toTime}`)
    return parts.join('; ')
}

const PriceLists = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, companyRecord, company, centralCompany, enabledModules } = useContext(ContextProvider)
    // A distributor sells on Sales documents alone, with no till to price.
    const hasTill = fitsIndustry(centralCompany, enabledModules).part('config:posSettings')
    const usual = hasTill ? {} : { channels: ['sales'] }
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedList, from, back, done: doneList } = useAskedFor('priceList')
    const { asked: askedRequest, from: requestFrom, back: requestBack, done: doneRequest } = useAskedFor('pricingRequest')
    const backFrom = from || requestFrom
    const goBack = from ? back : requestBack

    const [tab, setTab] = useKept('tab', 'lists')
    const [query, setQuery] = useKept('query', '')
    const [openId, setOpenId] = useKept('open', null)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [detail, setDetail] = useState(null)
    const [listForm, setListForm] = useState(null)
    const [promoForm, setPromoForm] = useState(null)
    const [groupForm, setGroupForm] = useState(null)
    const [decide, setDecide] = useState(null)
    const turn = useRef(0)

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('price-lists/overview')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Price lists could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
        if (!resp.may?.see) setTab('approvals')
    }
    const loadList = async (by) => {
        const resp = await ask('price-lists/list/get', by)
        if (resp?.err || !resp?.ok) { setDetail(null); setProblem(resp?.mess || 'The price list could not be loaded.'); return null }
        setDetail(resp)
        return resp
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (openId) loadList({ listId: openId }); else setDetail(null) }, [openId]) // eslint-disable-line react-hooks/exhaustive-deps
    // A list number opened from elsewhere (?priceList=PL-000001).
    useEffect(() => {
        if (!askedList) return
        loadList({ listNo: askedList }).then((resp) => {
            if (resp) setOpenId(String(resp.list._id))
            else setProblem(`Price list ${askedList} could not be opened. It may not exist, or you do not have access to Price lists.`)
            doneList()
        })
    }, [askedList]) // eslint-disable-line react-hooks/exhaustive-deps
    // A pricing request opened from a Sales document (?pricingRequest=PRQ-000001).
    // Only requests this person may see come back in the overview, so one
    // they may not see is simply not found.
    useEffect(() => {
        if (!askedRequest || !data) return
        setTab('approvals')
        if ((data.requests || []).some((r) => r.requestNo === askedRequest)) setQuery(askedRequest)
        else setProblem(`Pricing request ${askedRequest} could not be opened. You may not be one of its approvers, or it does not exist.`)
        doneRequest()
    }, [askedRequest, data]) // eslint-disable-line react-hooks/exhaustive-deps

    const act = async (path, body, after) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return false }
        say(resp.mess || 'Done.')
        if (after) after(resp)
        await load()
        if (openId) await loadList({ listId: openId })
        return true
    }

    const may = data?.may || {}
    const customersById = useMemo(() => new Map((data?.customers || []).map((c) => [c._id, c])), [data])
    const groupsById = useMemo(() => new Map((data?.groups || []).map((g) => [String(g._id), g])), [data])
    const productsById = useMemo(() => new Map((data?.products || []).map((p) => [p.i_d, p])), [data])
    const customerName = (id) => { const c = customersById.get(id); return c ? `${c.name} (${c.customerNo})` : id }
    const targetsOf = (list) => {
        if (list.scope === 'customer') return list.customerIds.map(customerName).join(', ')
        if (list.scope === 'group') return list.groupIds.map((id) => groupsById.get(id)?.name || id).join(', ')
        return list.salesPoints.join(', ')
    }
    const words = query.trim().toLowerCase()
    const fits = (text) => !words || text.toLowerCase().includes(words)
    const lists = (data?.lists || []).filter((l) => fits(`${l.listNo} ${l.name} ${targetsOf(l)}`))
    const promotions = (data?.promotions || []).filter((p) => fits(`${p.promoNo} ${p.name} ${promoText(p)}`))
    const groups = (data?.groups || []).filter((g) => fits(`${g.name} ${g.customerIds.map(customerName).join(' ')}`))
    const requests = (data?.requests || []).filter((r) => fits(`${r.requestNo} ${r.docNo} ${r.customerName}`))
    const waiting = (data?.requests || []).filter((r) => r.status === 'requested')

    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])

    const listPdf = async () => {
        if (!detail) return
        const { list, lines } = detail
        const rows = lines.map((line) => ({
            product: `${line.productName} (${line.productId})`,
            from: String(line.minQty),
            price: money(line.price),
            floor: line.floor > 0 ? money(line.floor) : 'None',
        }))
        const columns = [
            { name: 'Product', reference: 'product' },
            { name: 'From quantity', reference: 'from', numeric: true },
            { name: 'Price', reference: 'price', numeric: true },
            ...(may.override || may.manageLists ? [{ name: 'Floor', reference: 'floor', numeric: true }] : []),
        ]
        if (!(may.override || may.manageLists)) rows.forEach((row) => { delete row.floor })
        const made = await generatePDF(rows, columns, companyInfo, datesOf(list), `Price list ${list.listNo}, ${list.name}`, { For: `${SCOPE_WORDS[list.scope]}: ${targetsOf(list)}`, 'Used on': list.channels.map((c) => CHANNEL_WORDS[c]).join(', ') })
        if (made !== false) say('Price list downloaded.')
    }

    const docLink = (r) => {
        const go = linkTo('business-partners', { doc: r.docNo }, HERE)
        const text = `${DOC_WORDS[r.docType] || r.docType} ${r.docNo}`
        return go ? <button type='button' className='ux-row-button prl-inline' onClick={go}>{text}</button> : text
    }

    if (!data && failed) return <main className='ux prl'><SectionHead title='Price lists' /><Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></main>

    const tabs = [
        ...(may.see !== false ? [{ key: 'lists', label: 'Price lists' }, { key: 'promotions', label: 'Promotions' }, { key: 'groups', label: 'Customer groups' }] : []),
        { key: 'approvals', label: `Pricing approvals (${waiting.length})` },
    ]
    const opened = detail?.list
    return (
        <main className='ux prl'>
            <SectionHead
                title='Price lists'
                description={hasTill ? 'Prices for customers, customer groups and sales points, and promotions at the till. The till and Sales documents use them, and the server checks them again.' : 'Prices for customers, customer groups and sales points, and promotions. Sales documents use them, and the server checks them again.'}
                actions={(
                    <>
                        {backFrom && !openId ? <Button onClick={goBack}><IoArrowBack /> Back to {backFrom}</Button> : null}
                        {may.manageLists ? <Button variant='primary' onClick={() => { setProblem(''); setListForm({ ...EMPTY_LIST, ...usual, ...(hasTill ? {} : { scope: 'customer' }) }) }}><IoAdd /> New price list</Button> : null}
                        {may.managePromotions ? <Button onClick={() => { setProblem(''); setPromoForm({ ...EMPTY_PROMO, ...usual }) }}><IoAdd /> New promotion</Button> : null}
                        {may.manageLists ? <Button onClick={() => { setProblem(''); setGroupForm({ name: '', customerIds: [] }) }}><IoAdd /> New customer group</Button> : null}
                    </>
                )}
            />
            {problem && !listForm && !promoForm && !groupForm && !decide ? <div className='ux-message'><Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {failed && data ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Price lists in use' value={data ? String((data.lists || []).filter((l) => l.status === 'active').length) : ''} loading={!data} onOpen={data && may.see ? () => setTab('lists') : undefined} openLabel='Show the price lists' />
                <Stat label='Promotions running' value={data ? String((data.promotions || []).filter((p) => p.status === 'active').length) : ''} loading={!data} onOpen={data && may.see ? () => setTab('promotions') : undefined} openLabel='Show the promotions' />
                <Stat label='Prices waiting for approval' value={String(waiting.length)} loading={!data} tone={waiting.some((r) => r.canDecide) ? 'warn' : ''} note={waiting.some((r) => r.canDecide) ? `${waiting.filter((r) => r.canDecide).length} for you to decide` : 'Nothing for you to decide'} onOpen={data ? () => setTab('approvals') : undefined} openLabel='Show the pricing approvals' />
            </div>

            <Tabs label='What to show' items={tabs} value={tab} onChange={setTab} />

            {!data ? <Card><Loading label='Loading price lists' rows={5} /></Card> : (
                <Card flush>
                    <div className='ux-toolbar'>
                        <SearchBox label='Search' placeholder='Number, name, customer or product' value={query} onChange={(e) => setQuery(e.target.value)} />
                    </div>
                    {tab === 'lists' ? (
                        lists.length ? (
                            <Paged rows={lists} label='Price lists' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>List</th><th>Name</th><th>For</th><th>Used on</th><th>Runs</th><th className='is-num'>Lines</th><th>Changed</th><th>State</th></tr></thead>
                                        <tbody>
                                            {page.map((l) => (
                                                <tr key={l._id} onClick={() => setOpenId(String(l._id))}>
                                                    <td className='ux-id'><button type='button' className='ux-row-button'>{l.listNo}</button></td>
                                                    <td>{l.name}</td>
                                                    <td>{SCOPE_WORDS[l.scope]}<small className='prl-sub'>{targetsOf(l)}</small></td>
                                                    <td>{l.channels.map((c) => CHANNEL_WORDS[c]).join(', ')}</td>
                                                    <td>{datesOf(l)}</td>
                                                    <td className='is-num'>{l.lineCount}</td>
                                                    <td>{who(l.updatedBy || l.createdBy)}<small className='prl-sub'>{when(l.updatedAt || l.createdAt)}</small></td>
                                                    <td><Tag tone={l.status === 'active' ? 'good' : ''}>{l.status === 'active' ? 'In use' : 'Archived'}</Tag></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No price list matches that' : 'No price lists yet'}>{may.manageLists ? 'Use New price list to set prices for customers, groups or sales points.' : 'Someone with Create and change price lists sets them up.'}</Empty>
                    ) : null}
                    {tab === 'promotions' ? (
                        promotions.length ? (
                            <Paged rows={promotions} label='Promotions' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Promotion</th><th>Name</th><th>What</th><th>Runs on</th><th>Sales points</th><th>When</th><th>Changed</th><th>State</th><th><span className='prl-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {page.map((p) => (
                                                <tr key={p._id}>
                                                    <td className='ux-id'>{p.promoNo}</td>
                                                    <td>{p.name}</td>
                                                    <td>{KIND_WORDS[p.kind]}<small className='prl-sub'>{promoText(p)}</small></td>
                                                    <td>{(p.channels?.length ? p.channels : ['pos']).map((c) => CHANNEL_WORDS[c]).join(', ')}</td>
                                                    <td>{(p.salesPoints || []).length ? p.salesPoints.join(', ') : 'Every sales point'}</td>
                                                    <td>{promoWhen(p)}</td>
                                                    <td>{who(p.updatedBy || p.createdBy)}<small className='prl-sub'>{when(p.updatedAt || p.createdAt)}</small></td>
                                                    <td><Tag tone={p.status === 'active' ? 'good' : ''}>{p.status === 'active' ? 'Running' : 'Ended'}</Tag></td>
                                                    <td className='is-end'>
                                                        {may.managePromotions ? (
                                                            <span className='prl-actions'>
                                                                <Button small disabled={busy} onClick={() => { setProblem(''); setPromoForm({ ...EMPTY_PROMO, ...p, channels: p.channels?.length ? p.channels : ['pos'], price: String(p.price ?? ''), percent: String(p.percent ?? ''), buyQty: String(p.buyQty ?? 1), getQty: String(p.getQty ?? 1), getPercent: String(p.getPercent ?? 100), promoId: p._id }) }}>Change</Button>
                                                                <Button small variant='quiet' disabled={busy} onClick={() => act('price-lists/promotion/end', { promoId: p._id, end: p.status === 'active' })}>{p.status === 'active' ? 'End it' : 'Run again'}</Button>
                                                            </span>
                                                        ) : null}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No promotion matches that' : 'No promotions yet'}>{may.managePromotions ? 'Use New promotion for a buy and get, a category discount or a happy hour.' : 'Someone with Create, change and end promotions sets them up.'}</Empty>
                    ) : null}
                    {tab === 'groups' ? (
                        groups.length ? (
                            <Paged rows={groups} label='Customer groups' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Group</th><th>Customers</th><th>Changed</th><th>State</th><th><span className='prl-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {page.map((g) => (
                                                <tr key={g._id}>
                                                    <td><strong>{g.name}</strong></td>
                                                    <td>{countOf(g.customerIds.length, 'customer', 'customers')}<small className='prl-sub'>{g.customerIds.map(customerName).join(', ')}</small></td>
                                                    <td>{who(g.updatedBy || g.createdBy)}<small className='prl-sub'>{when(g.updatedAt || g.createdAt)}</small></td>
                                                    <td><Tag tone={g.status === 'active' ? 'good' : ''}>{g.status === 'active' ? 'In use' : 'Archived'}</Tag></td>
                                                    <td className='is-end'>
                                                        {may.manageLists ? (
                                                            <span className='prl-actions'>
                                                                <Button small disabled={busy} onClick={() => { setProblem(''); setGroupForm({ groupId: g._id, name: g.name, customerIds: g.customerIds }) }}>Change</Button>
                                                                <Button small variant='quiet' disabled={busy} onClick={() => act('price-lists/group/archive', { groupId: g._id, archive: g.status === 'active' })}>{g.status === 'active' ? 'Archive' : 'Use again'}</Button>
                                                            </span>
                                                        ) : null}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No group matches that' : 'No customer groups yet'}>Groups let one price list cover many customers, such as all trade buyers.</Empty>
                    ) : null}
                    {tab === 'approvals' ? (
                        requests.length ? (
                            <Paged rows={requests} label='Pricing approvals' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Request</th><th>Document</th><th>Customer</th><th>Prices below the floor</th><th>Why</th><th>Asked by</th><th>Approvals</th><th>State</th><th><span className='prl-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {page.map((r) => (
                                                <tr key={r._id}>
                                                    <td className='ux-id'>{r.requestNo}<small className='prl-sub'>{when(r.requestedAt)}</small></td>
                                                    <td>{docLink(r)}</td>
                                                    <td>{`${r.customerName}${r.customerNo ? ` (${r.customerNo})` : ''}`}</td>
                                                    <td>{r.lines.map((l) => <div key={l.productId}>{`${l.name}: ${money(l.price)}, floor ${money(l.floor)}, list ${money(l.listPrice)}`}</div>)}</td>
                                                    <td>{r.reason || <span className='ux-muted'>None given</span>}{r.decisionNote ? <small className='prl-sub'>{`Decision: ${r.decisionNote}`}</small> : null}</td>
                                                    <td>{who(r.requestedBy)}</td>
                                                    <td>{(r.approvals || []).length ? r.approvals.map((a) => <div key={`${a.by}-${a.level}`}>{`Rank ${a.level}: ${who(a.by)}, ${when(a.at)}`}</div>) : 'None yet'}</td>
                                                    <td><Tag tone={REQUEST_STATES[r.status]?.tone}>{REQUEST_STATES[r.status]?.label || r.status}</Tag>{r.decidedBy && r.status !== 'requested' ? <small className='prl-sub'>{`By ${who(r.decidedBy)}, ${when(r.decidedAt)}`}</small> : null}</td>
                                                    <td className='is-end'>
                                                        <span className='prl-actions'>
                                                            {r.canDecide ? <Button small variant='primary' disabled={busy} onClick={() => { setProblem(''); setDecide({ request: r, approve: true, note: '' }) }}>Approve</Button> : null}
                                                            {r.canDecide ? <Button small disabled={busy} onClick={() => { setProblem(''); setDecide({ request: r, approve: false, note: '' }) }}>Turn down</Button> : null}
                                                            {r.canWithdraw ? <Button small variant='quiet' disabled={busy} onClick={() => act('price-lists/request/withdraw', { requestId: r._id })}>Withdraw</Button> : null}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title='No pricing approvals'>A Sales quote or order priced below the floor waits here for the approvers in Settings, Approval Rules, Price lists.</Empty>
                    ) : null}
                </Card>
            )}

            {openId ? (
                <SlideOver
                    wide
                    title={opened ? `Price list ${opened.listNo}` : 'Price list'}
                    subtitle={opened ? `${opened.name}, ${SCOPE_WORDS[opened.scope]}` : ''}
                    onClose={() => { setOpenId(null); setDetail(null) }}
                    footer={opened ? (
                        <div className='prl-panel-actions'>
                            {may.manageLists ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); setListForm({ ...EMPTY_LIST, ...opened, listId: String(opened._id), lines: detail.lines.map((l) => ({ productId: l.productId, minQty: String(l.minQty), price: String(l.price), floor: l.floor > 0 ? String(l.floor) : '' })) }) }}>Change the list</Button> : null}
                            <Button disabled={busy || !detail} onClick={listPdf}><IoDownloadOutline /> Price list PDF</Button>
                            {may.manageLists ? <Button variant='quiet' disabled={busy} onClick={() => act('price-lists/list/archive', { listId: String(opened._id), archive: opened.status === 'active' })}>{opened.status === 'active' ? 'Archive' : 'Use again'}</Button> : null}
                        </div>
                    ) : null}
                >
                    {!detail ? <Loading label='Loading the price list' rows={4} /> : (
                        <>
                            <dl className='prl-facts'>
                                <div><dt>For</dt><dd>{`${SCOPE_WORDS[opened.scope]}: ${targetsOf(opened)}`}</dd></div>
                                <div><dt>Used on</dt><dd>{opened.channels.map((c) => CHANNEL_WORDS[c]).join(', ')}</dd></div>
                                <div><dt>Runs</dt><dd>{datesOf(opened)}</dd></div>
                                <div><dt>State</dt><dd>{opened.status === 'active' ? 'In use' : 'Archived'}</dd></div>
                                <div><dt>Made</dt><dd>{`${who(opened.createdBy)}, ${when(opened.createdAt)}`}</dd></div>
                                {opened.notes ? <div><dt>Notes</dt><dd>{opened.notes}</dd></div> : null}
                            </dl>
                            <h3 className='ux-section'>Prices</h3>
                            {detail.lines.length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Product</th><th className='is-num'>From quantity</th><th className='is-num'>Price</th><th className='is-num'>Product price</th>{may.override || may.manageLists ? <th className='is-num'>Floor</th> : null}<th>Changed</th></tr></thead>
                                        <tbody>
                                            {detail.lines.map((l) => (
                                                <tr key={l._id}>
                                                    <td>{`${l.productName} (${l.productId})`}</td>
                                                    <td className='is-num'>{l.minQty}</td>
                                                    <td className='is-num'>{money(l.price)}</td>
                                                    <td className='is-num'>{productsById.get(l.productId) ? money(productsById.get(l.productId).salesPrice) : ''}</td>
                                                    {may.override || may.manageLists ? <td className='is-num'>{l.floor > 0 ? money(l.floor) : 'None'}</td> : null}
                                                    <td>{who(l.changedBy || l.addedBy)}<small className='prl-sub'>{when(l.changedAt || l.addedAt)}</small></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            ) : <Empty title='No prices on this list yet'>{may.manageLists ? 'Use Change the list to add products.' : ''}</Empty>}
                            {detail.removed ? <p className='ux-note'>{`${countOf(detail.removed, 'line was', 'lines were')} taken off this list and kept on record.`}</p> : null}
                            <h3 className='ux-section'>History</h3>
                            <ul className='prl-history'>{(opened.history || []).slice().reverse().map((h, i) => <li key={i}>{`${when(h.at)}: ${h.action}${h.note ? `, ${h.note}` : ''} by ${who(h.by)}`}</li>)}</ul>
                        </>
                    )}
                </SlideOver>
            ) : null}

            {listForm ? <ListForm hasTill={hasTill} initial={listForm} data={data} busy={busy} problem={problem} onClose={() => setListForm(null)} onSave={(body) => act('price-lists/list/save', body, () => setListForm(null))} /> : null}
            {promoForm ? <PromoForm hasTill={hasTill} initial={promoForm} data={data} busy={busy} problem={problem} onClose={() => setPromoForm(null)} onSave={(body) => act('price-lists/promotion/save', body, () => setPromoForm(null))} /> : null}
            {groupForm ? <GroupForm initial={groupForm} data={data} busy={busy} problem={problem} onClose={() => setGroupForm(null)} onSave={(body) => act('price-lists/group/save', body, () => setGroupForm(null))} /> : null}
            {decide ? (
                <Dialog
                    title={`${decide.approve ? 'Approve' : 'Turn down'} ${decide.request.requestNo}`}
                    onClose={() => setDecide(null)}
                    onSubmit={() => act('price-lists/request/decide', { requestId: decide.request._id, approve: decide.approve, note: decide.note }, () => setDecide(null))}
                    footer={<><Button onClick={() => setDecide(null)}>Cancel</Button><Button type='submit' variant={decide.approve ? 'primary' : 'danger'} disabled={busy}>{decide.approve ? 'Approve' : 'Turn down'}</Button></>}
                >
                    {problem ? <Notice tone='warn' title='Not done'><span role='alert'>{problem}</span></Notice> : null}
                    <p>{`${DOC_WORDS[decide.request.docType]} ${decide.request.docNo} for ${decide.request.customerName}.`}</p>
                    <Field label={decide.approve ? 'Note (optional)' : 'Why it is turned down'}><textarea value={decide.note} maxLength={500} rows={3} onChange={(e) => setDecide((d) => ({ ...d, note: e.target.value }))} /></Field>
                </Dialog>
            ) : null}
        </main>
    )
}

const Ticks = ({ options, chosen, onChange, empty }) => (
    <div className='prl-ticks'>
        {options.map(([value, label]) => (
            <label key={value} className='prl-tick'><input type='checkbox' checked={chosen.includes(value)} onChange={() => onChange(chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value])} /> {label}</label>
        ))}
        {!options.length ? <span className='ux-muted'>{empty}</span> : null}
    </div>
)

const ProductInput = ({ label, value, products, onChange, hint }) => (
    <Field label={label} hint={hint}>
        <input list='prl-products' value={value} placeholder='Type a name or ID' onChange={(e) => {
            const typed = e.target.value
            const found = products.find((p) => `${p.name} (${p.i_d})` === typed)
            onChange(found ? found.i_d : typed)
        }} />
    </Field>
)
const productLabel = (products, id) => { const p = products.find((x) => x.i_d === id); return p ? `${p.name} (${p.i_d})` : id }

// Till is left out where there is none, unless the record already runs there.
const channelsFor = (hasTill, chosen) => Object.entries(CHANNEL_WORDS).filter(([key]) => key !== 'pos' || hasTill || chosen.includes('pos'))

export const ListForm = ({ hasTill = true, initial, data, busy, problem, onClose, onSave }) => {
    const [values, setValues] = useState(initial)
    const products = data?.products || []
    const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }))
    const setLine = (at, key, value) => setValues((v) => ({ ...v, lines: v.lines.map((l, i) => (i === at ? { ...l, [key]: value } : l)) }))
    const save = () => onSave({
        ...(values.listId ? { listId: values.listId } : {}),
        name: values.name,
        scope: values.scope,
        channels: values.channels,
        customerIds: values.scope === 'customer' ? values.customerIds : [],
        groupIds: values.scope === 'group' ? values.groupIds : [],
        salesPoints: values.scope === 'salesPoint' ? values.salesPoints : [],
        startsOn: values.startsOn,
        endsOn: values.endsOn,
        notes: values.notes,
        lines: values.lines.filter((l) => l.productId || l.price).map((l) => ({ productId: l.productId, minQty: Number(l.minQty || 1), price: Number(l.price), floor: l.floor === '' ? '' : Number(l.floor) })),
    })
    return (
        <Dialog
            wide
            title={values.listId ? `Change price list ${values.listNo}` : 'New price list'}
            onClose={onClose}
            onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save the price list</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
            <datalist id='prl-products'>{products.map((p) => <option key={p.i_d} value={`${p.name} (${p.i_d})`} />)}</datalist>
            <div className='prl-form'>
                <Field label='Name'><input value={values.name} maxLength={120} onChange={set('name')} required /></Field>
                <Field label='For'>
                    <select value={values.scope} onChange={set('scope')}>
                        {Object.entries(SCOPE_WORDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </Field>
                <Field label='Starts' hint='Empty starts now.'><input type='date' value={values.startsOn} onChange={set('startsOn')} /></Field>
                <Field label='Ends' hint='Empty has no end.'><input type='date' value={values.endsOn} onChange={set('endsOn')} /></Field>
                <Field label='Used on' wide>
                    <Ticks options={channelsFor(hasTill, values.channels)} chosen={values.channels} onChange={(channels) => setValues((v) => ({ ...v, channels }))} />
                </Field>
                {values.scope === 'customer' ? (
                    <Field label='Customers' hint='Company customers from Customers and Vendors.' wide>
                        <Ticks options={(data?.customers || []).map((c) => [c._id, `${c.name} (${c.customerNo})`])} chosen={values.customerIds} onChange={(customerIds) => setValues((v) => ({ ...v, customerIds }))} empty='No company customers yet.' />
                    </Field>
                ) : null}
                {values.scope === 'group' ? (
                    <Field label='Customer groups' wide>
                        <Ticks options={(data?.groups || []).filter((g) => g.status === 'active').map((g) => [String(g._id), g.name])} chosen={values.groupIds} onChange={(groupIds) => setValues((v) => ({ ...v, groupIds }))} empty='No customer groups yet. Make one with New customer group.' />
                    </Field>
                ) : null}
                {values.scope === 'salesPoint' ? (
                    <Field label='Sales points' wide>
                        <Ticks options={(data?.salesPoints || []).map((name) => [name, name])} chosen={values.salesPoints} onChange={(salesPoints) => setValues((v) => ({ ...v, salesPoints }))} empty='No sales locations are set up in Settings, General Config, Warehouses.' />
                    </Field>
                ) : null}
                <Field label='Notes' wide><textarea value={values.notes} maxLength={500} rows={2} onChange={set('notes')} /></Field>
            </div>
            <h3 className='ux-section'>Prices</h3>
            <p className='ux-note'>One line per product and starting quantity. A second line for the same product from a higher quantity is a quantity break. The floor is the lowest anyone with Override prices may sell it for; leave it empty for none.</p>
            {values.lines.map((l, at) => (
                <div key={at} className='prl-line'>
                    <ProductInput label='Product' value={productLabel(products, l.productId)} products={products} onChange={(id) => setLine(at, 'productId', id)} />
                    <Field label='From quantity'><input type='number' min='1' step='any' value={l.minQty} onChange={(e) => setLine(at, 'minQty', e.target.value)} /></Field>
                    <Field label='Price'><input type='number' min='0' step='0.01' value={l.price} onChange={(e) => setLine(at, 'price', e.target.value)} /></Field>
                    <Field label='Floor'><input type='number' min='0' step='0.01' value={l.floor} onChange={(e) => setLine(at, 'floor', e.target.value)} /></Field>
                    <Button small variant='quiet' aria-label={`Take line ${at + 1} off`} onClick={() => setValues((v) => ({ ...v, lines: v.lines.filter((_, i) => i !== at) }))}><IoTrashOutline /> Take off</Button>
                </div>
            ))}
            <Button small onClick={() => setValues((v) => ({ ...v, lines: [...v.lines, { productId: '', minQty: '1', price: '', floor: '' }] }))}><IoAdd /> Add a product</Button>
        </Dialog>
    )
}

export const PromoForm = ({ hasTill = true, initial, data, busy, problem, onClose, onSave }) => {
    const [values, setValues] = useState(initial)
    const products = data?.products || []
    const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }))
    const save = () => onSave({
        ...(values.promoId ? { promoId: values.promoId } : {}),
        name: values.name,
        kind: values.kind,
        channels: values.channels,
        salesPoints: values.salesPoints,
        startsOn: values.startsOn,
        endsOn: values.endsOn,
        days: values.days,
        fromTime: values.fromTime,
        toTime: values.toTime,
        ...(values.kind === 'timed_price' ? { productId: values.productId, price: Number(values.price) } : {}),
        ...(values.kind === 'category_percent' ? { category: values.category, percent: Number(values.percent) } : {}),
        ...(values.kind === 'buy_get' ? { buyProductId: values.buyProductId, buyQty: Number(values.buyQty), getProductId: values.getProductId, getQty: Number(values.getQty), getPercent: Number(values.getPercent) } : {}),
    })
    return (
        <Dialog
            wide
            title={values.promoId ? `Change promotion ${values.promoNo}` : 'New promotion'}
            onClose={onClose}
            onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save the promotion</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
            <datalist id='prl-products'>{products.map((p) => <option key={p.i_d} value={`${p.name} (${p.i_d})`} />)}</datalist>
            <div className='prl-form'>
                <Field label='Name'><input value={values.name} maxLength={120} onChange={set('name')} required /></Field>
                <Field label='Kind'>
                    <select value={values.kind} onChange={set('kind')}>
                        {Object.entries(KIND_WORDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </Field>
                {values.kind === 'timed_price' ? (
                    <>
                        <ProductInput label='Product' value={productLabel(products, values.productId)} products={products} onChange={(id) => setValues((v) => ({ ...v, productId: id }))} />
                        <Field label='Price while it runs'><input type='number' min='0' step='0.01' value={values.price} onChange={set('price')} /></Field>
                    </>
                ) : null}
                {values.kind === 'category_percent' ? (
                    <>
                        <Field label='Product category'>
                            <select value={values.category} onChange={set('category')}>
                                <option value=''>Choose a category</option>
                                {(data?.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </Field>
                        <Field label='Percentage off'><input type='number' min='0' max='100' step='0.01' value={values.percent} onChange={set('percent')} /></Field>
                    </>
                ) : null}
                {values.kind === 'buy_get' ? (
                    <>
                        <ProductInput label='Buy this' value={productLabel(products, values.buyProductId)} products={products} onChange={(id) => setValues((v) => ({ ...v, buyProductId: id }))} />
                        <Field label='How many bought'><input type='number' min='1' step='1' value={values.buyQty} onChange={set('buyQty')} /></Field>
                        <ProductInput label='Get this' hint='The same product for buy two get one.' value={productLabel(products, values.getProductId)} products={products} onChange={(id) => setValues((v) => ({ ...v, getProductId: id }))} />
                        <Field label='How many go with them'><input type='number' min='1' step='1' value={values.getQty} onChange={set('getQty')} /></Field>
                        <Field label='Percent off those' hint='100 means free.'><input type='number' min='1' max='100' step='1' value={values.getPercent} onChange={set('getPercent')} /></Field>
                    </>
                ) : null}
                <Field label='Starts' hint='Empty starts now.'><input type='date' value={values.startsOn} onChange={set('startsOn')} /></Field>
                <Field label='Ends' hint='Empty has no end.'><input type='date' value={values.endsOn} onChange={set('endsOn')} /></Field>
                <Field label='From' hint='Five-minute steps. Empty for all day.'><input type='time' step='300' value={values.fromTime} onChange={set('fromTime')} /></Field>
                <Field label='Until'><input type='time' step='300' value={values.toTime} onChange={set('toTime')} /></Field>
                <Field label='Days' hint='None ticked means every day.' wide>
                    <Ticks options={DAY_WORDS.map((d, i) => [i, d])} chosen={values.days} onChange={(days) => setValues((v) => ({ ...v, days }))} />
                </Field>
                <Field label='Sales points' hint={hasTill ? 'None ticked means every till, and every place a Sales document line is sold from.' : 'None ticked means every place a Sales document line is sold from.'} wide>
                    <Ticks options={(data?.salesPoints || []).map((name) => [name, name])} chosen={values.salesPoints} onChange={(salesPoints) => setValues((v) => ({ ...v, salesPoints }))} empty='No sales locations are set up in Settings, General Config, Warehouses.' />
                </Field>
                <Field label='Runs on' hint='On Sales documents the discount goes on the line, worked out at the document date.' wide>
                    <Ticks options={channelsFor(hasTill, values.channels)} chosen={values.channels} onChange={(channels) => setValues((v) => ({ ...v, channels }))} />
                </Field>
            </div>
        </Dialog>
    )
}

export const GroupForm = ({ initial, data, busy, problem, onClose, onSave }) => {
    const [values, setValues] = useState(initial)
    return (
        <Dialog
            title={values.groupId ? `Change ${initial.name}` : 'New customer group'}
            onClose={onClose}
            onSubmit={() => onSave({ ...(values.groupId ? { groupId: values.groupId } : {}), name: values.name, customerIds: values.customerIds })}
            footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save the group</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
            <Field label='Name'><input value={values.name} maxLength={80} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} required /></Field>
            <Field label='Customers' hint='A customer sits in one group at a time.'>
                <Ticks options={(data?.customers || []).map((c) => [c._id, `${c.name} (${c.customerNo})`])} chosen={values.customerIds} onChange={(customerIds) => setValues((v) => ({ ...v, customerIds }))} empty='No company customers yet.' />
            </Field>
        </Dialog>
    )
}

export default withPlace(PriceLists)
