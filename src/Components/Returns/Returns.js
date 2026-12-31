import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoSearch } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { money } from '../Attendance/attendanceFields'
import { generatePDF } from '../../utils/exportUtils'
import './Returns.css'

/**
 * Returns, loyalty and vouchers (server: wageserver UserModule/Returns/returns.js).
 *
 * A return is made against a till receipt. Each line goes back to stock or
 * to damage, and the money goes back by a method the order was paid with or
 * as store credit, which is a voucher. A refund above the amount set here
 * waits for Approval Rules, Returns. Vouchers are sold here and taken at the
 * till; loyalty customers join at the till by phone number.
 *
 * Every amount is worked out by the server from the saved order. This page
 * only shows the buttons the overview says this person may use, and the
 * server checks the same permission on every request. Nothing is deleted.
 */
const HERE = 'Returns'
const STATES = {
    requested: { label: 'Waiting', tone: 'warn' },
    approved: { label: 'Approved, not finished', tone: 'warn' },
    done: { label: 'Done', tone: 'good' },
    rejected: { label: 'Turned down', tone: '' },
    withdrawn: { label: 'Withdrawn', tone: '' },
}
const VOUCHER_STATES = { active: { label: 'In use', tone: 'good' }, used: { label: 'Spent', tone: '' }, expired: { label: 'Expired', tone: '' } }
const STORE_CREDIT = 'store_credit'
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const methodName = (method) => (method === STORE_CREDIT ? 'Store credit' : method === 'none' ? 'No refund' : String(method || '').toUpperCase())
const freshKey = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

const Returns = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, companyRecord, company, centralCompany } = useContext(ContextProvider)
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedReturn, from, back, done: doneReturn } = useAskedFor('return')
    const { asked: askedOrder, from: orderFrom, back: orderBack, done: doneOrder } = useAskedFor('order')
    const { asked: askedVoucher, from: voucherFrom, back: voucherBack, done: doneVoucher } = useAskedFor('voucher')
    // A ledger entry opened from the General Ledger (?openGlSource=Returns:<id>
    // for a refund, Vouchers:<id> for a voucher sale).
    const { asked: askedGl, from: glFrom, back: glBack, done: doneGl } = useAskedFor('openGlSource')
    const backFrom = from || orderFrom || voucherFrom || glFrom
    const goBack = from ? back : orderFrom ? orderBack : voucherFrom ? voucherBack : glBack

    const [tab, setTab] = useKept('tab', 'returns')
    const [query, setQuery] = useKept('query', '')
    const [openNo, setOpenNo] = useKept('open', null)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [returning, setReturning] = useState(null)
    const [selling, setSelling] = useState(false)
    const [decide, setDecide] = useState(null)
    const [account, setAccount] = useState(null)
    const [adjusting, setAdjusting] = useState(null)
    const [finishing, setFinishing] = useState(null)
    const [made, setMade] = useState(null)
    const turn = useRef(0)

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('returns/overview')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Returns could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
        if (!resp.may?.see) setTab('returns')
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    // A return number opened from elsewhere (?return=RET-000001). Only returns
    // this person may see come back in the overview, so one they may not see
    // is not found.
    useEffect(() => {
        if (!askedReturn || !data) return
        setTab('returns')
        if ((data.returns || []).some((r) => r.returnNo === askedReturn)) setOpenNo(askedReturn)
        else setProblem(`Return ${askedReturn} could not be opened. You may not have access to it, or it does not exist.`)
        doneReturn()
    }, [askedReturn, data]) // eslint-disable-line react-hooks/exhaustive-deps
    // An order sent from the till's All orders to be returned (?order=ORD-1).
    useEffect(() => {
        if (!askedOrder || !data) return
        if (data.may?.process) { setProblem(''); setReturning({ orderNumber: askedOrder, auto: true }) }
        else setProblem('Making returns needs the Make returns permission. Ask a workspace admin for it under Team Access, Returns.')
        doneOrder()
    }, [askedOrder, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!askedGl || !data) return
        const [source, id] = askedGl.split(':')
        if (source === 'Returns') {
            const ret = (data.returns || []).find((r) => String(r._id) === id)
            if (ret) { setTab('returns'); setOpenNo(ret.returnNo) } else setProblem('The return this entry came from could not be opened. You may not have access to it.')
        } else if (source === 'Vouchers') {
            const voucher = (data.vouchers || []).find((v) => String(v._id) === id)
            if (voucher) { setTab('vouchers'); setQuery(voucher.voucherNo) } else setProblem('The voucher this entry came from could not be opened. You may not have access to it.')
        }
        doneGl()
    }, [askedGl, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!askedVoucher || !data) return
        setTab('vouchers')
        setQuery(askedVoucher)
        doneVoucher()
    }, [askedVoucher, data]) // eslint-disable-line react-hooks/exhaustive-deps

    const act = async (path, body, after) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return null }
        say(resp.mess || 'Done.')
        if (after) after(resp)
        await load()
        return resp
    }

    const may = data?.may || {}
    const words = query.trim().toLowerCase()
    const fits = (text) => !words || text.toLowerCase().includes(words)
    const returns = (data?.returns || []).filter((r) => fits(`${r.returnNo} ${r.orderNumber} ${r.reason} ${r.customerName || ''} ${r.voucherNo || ''}`))
    const vouchers = (data?.vouchers || []).filter((v) => fits(`${v.voucherNo} ${v.holderName || ''} ${v.phone || ''} ${v.source?.returnNo || ''}`))
    const accounts = (data?.accounts || []).filter((a) => fits(`${a.accountNo} ${a.name} ${a.phone}`))
    const waiting = (data?.returns || []).filter((r) => r.status === 'requested')
    const opened = (data?.returns || []).find((r) => r.returnNo === openNo) || null
    const today = new Date().toISOString().slice(0, 10)
    const voucherState = (v) => (v.status === 'active' && v.expiresOn && v.expiresOn < today ? 'expired' : v.status)
    const owed = (data?.vouchers || []).filter((v) => voucherState(v) === 'active').reduce((sum, v) => sum + Number(v.balance || 0), 0)

    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])

    const returnPdf = async (ret) => {
        const rows = ret.lines.map((line) => ({
            product: `${line.name} (${line.productId})`,
            quantity: String(line.quantity),
            unit: money(line.unitPrice),
            amount: money(line.amount),
            to: line.restock === 'damage' ? 'Damaged' : 'Back to stock',
        }))
        const columns = [
            { name: 'Product', reference: 'product' },
            { name: 'Quantity', reference: 'quantity', numeric: true },
            { name: 'Unit price', reference: 'unit', numeric: true },
            { name: 'Amount', reference: 'amount', numeric: true },
            { name: 'Goes', reference: 'to' },
        ]
        const saved = await generatePDF(rows, columns, companyInfo, when(ret.requestedAt), `Return ${ret.returnNo}`, {
            Order: ret.orderNumber,
            Refund: `${money(ret.amount)}, ${methodName(ret.refund?.method)}${ret.voucherNo ? ` (${ret.voucherNo})` : ''}`,
            Reason: ret.reason,
            State: STATES[ret.status]?.label || ret.status,
        })
        if (saved !== false) say('Return note downloaded.')
    }
    const voucherPdf = async (voucher) => {
        const saved = await generatePDF([{ code: voucher.code, amount: money(voucher.amount), expires: voucher.expiresOn || 'No expiry' }], [
            { name: 'Voucher code', reference: 'code' },
            { name: 'Value', reference: 'amount', numeric: true },
            { name: 'Expires', reference: 'expires' },
        ], companyInfo, when(Date.now()), `Voucher ${voucher.voucherNo}`, { For: voucher.holderName || 'The holder', Use: 'Give the code at the till. Whoever has the code can spend it.' })
        if (saved !== false) say('Voucher slip downloaded.')
    }

    const orderLink = (orderNumber) => {
        const go = linkTo('pos', { openGlSource: `Orders:${orderNumber}` }, HERE)
        return go ? <button type='button' className='ux-row-button ret-inline' onClick={go}>{orderNumber}</button> : orderNumber
    }

    if (!data && failed) return <main className='ux ret'><SectionHead title='Returns' /><Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></main>

    const tabs = [
        { key: 'returns', label: `Returns (${waiting.length} waiting)` },
        ...(may.see ? [{ key: 'vouchers', label: 'Vouchers' }, { key: 'loyalty', label: 'Loyalty' }] : []),
        ...(may.loyalty || may.threshold ? [{ key: 'settings', label: 'Settings' }] : []),
    ]
    return (
        <main className='ux ret'>
            <SectionHead
                title='Returns'
                description='Goods brought back against a till receipt, refunds, gift vouchers and loyalty points. The server works out every amount from the order.'
                actions={(
                    <>
                        {backFrom && !openNo ? <Button onClick={goBack}><IoArrowBack /> Back to {backFrom}</Button> : null}
                        {may.process ? <Button variant='primary' onClick={() => { setProblem(''); setReturning({ orderNumber: '' }) }}><IoAdd /> New return</Button> : null}
                        {may.issue ? <Button onClick={() => { setProblem(''); setSelling(true) }}><IoAdd /> Sell a voucher</Button> : null}
                    </>
                )}
            />
            {problem && !returning && !selling && !decide && !account ? <div className='ux-message'><Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {failed && data ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Returns waiting for approval' value={String(waiting.length)} loading={!data} tone={waiting.some((r) => r.canDecide) ? 'warn' : ''} note={waiting.some((r) => r.canDecide) ? `${waiting.filter((r) => r.canDecide).length} for you to decide` : 'Nothing for you to decide'} onOpen={data ? () => setTab('returns') : undefined} openLabel='Show the returns' />
                {may.see ? <Stat label='Still on vouchers' value={money(owed)} loading={!data} note='Owed to voucher holders' onOpen={() => setTab('vouchers')} openLabel='Show the vouchers' /> : null}
                {may.see ? <Stat label='Loyalty' value={data ? (data.settings?.loyaltyOn ? 'On' : 'Off') : ''} loading={!data} note={data?.settings?.loyaltyOn ? `1 point per ${money(data.settings.spendPerPoint)}, worth ${money(data.settings.pointValue)}` : 'Turn it on in Settings'} onOpen={() => setTab('loyalty')} openLabel='Show the loyalty customers' /> : null}
            </div>

            <Tabs label='What to show' items={tabs} value={tab} onChange={setTab} />

            {!data ? <Card><Loading label='Loading returns' rows={5} /></Card> : (
                <Card flush>
                    {tab !== 'settings' ? (
                        <div className='ux-toolbar'>
                            <SearchBox label='Search' placeholder='Number, order, name or phone' value={query} onChange={(e) => setQuery(e.target.value)} />
                        </div>
                    ) : null}
                    {tab === 'returns' ? (
                        returns.length ? (
                            <Paged rows={returns} label='Returns' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Return</th><th>Order</th><th>Goods</th><th className='is-num'>Refund</th><th>How</th><th>Reason</th><th>Made by</th><th>State</th></tr></thead>
                                        <tbody>
                                            {page.map((r) => (
                                                <tr key={r._id} onClick={() => setOpenNo(r.returnNo)}>
                                                    <td className='ux-id'><button type='button' className='ux-row-button'>{r.returnNo}</button><small className='ret-sub'>{when(r.requestedAt)}</small></td>
                                                    <td onClick={(e) => e.stopPropagation()}>{orderLink(r.orderNumber)}</td>
                                                    <td>{r.lines.map((l) => <div key={l.productId}>{`${l.quantity} x ${l.name}${l.restock === 'damage' ? ', damaged' : ''}`}</div>)}</td>
                                                    <td className='is-num'>{money(r.amount)}</td>
                                                    <td>{methodName(r.refund?.method)}{r.voucherNo ? <small className='ret-sub'>{r.voucherNo}</small> : null}</td>
                                                    <td>{r.reason}</td>
                                                    <td>{who(r.requestedBy)}</td>
                                                    <td><Tag tone={STATES[r.status]?.tone}>{STATES[r.status]?.label || r.status}</Tag>{r.applyError ? <small className='ret-sub ret-bad'>{r.applyError}</small> : null}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No return matches that' : 'No returns yet'}>{may.process ? 'Use New return with the order number from the receipt, or Return items from the till\'s All orders.' : 'Someone with Make returns records them.'}</Empty>
                    ) : null}
                    {tab === 'vouchers' ? (
                        vouchers.length ? (
                            <Paged rows={vouchers} label='Vouchers' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Voucher</th><th>Code</th><th>Kind</th><th>For</th><th className='is-num'>Value</th><th className='is-num'>Left</th><th>Expires</th><th>Made</th><th>State</th><th><span className='ret-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {page.map((v) => {
                                                const state = voucherState(v)
                                                return (
                                                    <tr key={v._id}>
                                                        <td className='ux-id'>{v.voucherNo}</td>
                                                        <td className='ret-code'>{v.code}</td>
                                                        <td>{v.kind === 'credit' ? 'Store credit' : 'Gift voucher'}{v.source?.returnNo ? <small className='ret-sub'>{`From ${v.source.returnNo}`}</small> : null}</td>
                                                        <td>{v.holderName || <span className='ux-muted'>Not named</span>}{v.phone ? <small className='ret-sub'>{v.phone}</small> : null}</td>
                                                        <td className='is-num'>{money(v.amount)}</td>
                                                        <td className='is-num'>{money(v.balance)}</td>
                                                        <td>{v.expiresOn || 'No expiry'}</td>
                                                        <td>{who(v.createdBy)}<small className='ret-sub'>{when(v.createdAt)}</small></td>
                                                        <td><Tag tone={VOUCHER_STATES[state]?.tone}>{VOUCHER_STATES[state]?.label || state}</Tag>{v.ledger === 'failed' ? <small className='ret-sub ret-bad'>{`Not posted: ${v.ledgerError || ''}`}</small> : null}</td>
                                                        <td className='is-end'>
                                                            <span className='ret-actions'>
                                                                {may.issue && !v.code.startsWith('*') ? <Button small disabled={busy} onClick={() => voucherPdf(v)}><IoDownloadOutline /> Slip</Button> : null}
                                                                {may.issue && v.ledger === 'failed' ? <Button small disabled={busy} onClick={() => act('returns/voucher/repost', { voucherId: v._id })}>Post to ledger</Button> : null}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No voucher matches that' : 'No vouchers yet'}>{may.issue ? 'Use Sell a voucher. Store credit from a return shows here too.' : 'Someone with Sell gift vouchers sells them.'}</Empty>
                    ) : null}
                    {tab === 'loyalty' ? (
                        accounts.length ? (
                            <Paged rows={accounts} label='Loyalty customers' size={20} resetKey={query}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Customer</th><th>Phone</th><th className='is-num'>Points</th><th className='is-num'>Worth</th><th className='is-num'>Earned</th><th className='is-num'>Used</th><th>Joined</th><th>State</th><th><span className='ret-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {page.map((a) => (
                                                <tr key={a.accountNo}>
                                                    <td><strong>{`${a.name} (${a.accountNo})`}</strong></td>
                                                    <td>{a.phone}</td>
                                                    <td className='is-num'>{Number(a.points || 0).toLocaleString()}</td>
                                                    <td className='is-num'>{money(Number(a.points || 0) * Number(data.settings?.pointValue || 0))}</td>
                                                    <td className='is-num'>{Number(a.earned || 0).toLocaleString()}</td>
                                                    <td className='is-num'>{Number(a.redeemed || 0).toLocaleString()}</td>
                                                    <td>{who(a.createdBy)}<small className='ret-sub'>{when(a.createdAt)}</small></td>
                                                    <td><Tag tone={a.status === 'active' ? 'good' : ''}>{a.status === 'active' ? 'In use' : 'Closed'}</Tag></td>
                                                    <td className='is-end'>{may.loyalty ? <span className='ret-actions'><Button small disabled={busy} onClick={() => { setProblem(''); setAccount({ ...a }) }}>Change</Button><Button small disabled={busy || a.status !== 'active'} onClick={() => { setProblem(''); setAdjusting({ account: a, points: '', reason: '', key: freshKey() }) }}>Change points</Button></span> : null}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty title={query ? 'No customer matches that' : 'No loyalty customers yet'}>{data.settings?.loyaltyOn ? 'Customers join at the till: on the payment screen, type their phone number under Loyalty.' : 'Loyalty is off. Turn it on in Settings.'}</Empty>
                    ) : null}
                    {tab === 'settings' ? <SettingsForm settings={data.settings} may={may} busy={busy} onSave={(body) => act('returns/settings/save', body)} /> : null}
                </Card>
            )}

            {opened ? (
                <SlideOver
                    wide
                    title={`Return ${opened.returnNo}`}
                    subtitle={`Order ${opened.orderNumber}, ${STATES[opened.status]?.label || opened.status}`}
                    onClose={() => setOpenNo(null)}
                    footer={(
                        <div className='ret-panel-actions'>
                            {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                            {opened.canDecide ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); setDecide({ ret: opened, approve: true, note: '' }) }}>Approve</Button> : null}
                            {opened.canDecide ? <Button disabled={busy} onClick={() => { setProblem(''); setDecide({ ret: opened, approve: false, note: '' }) }}>Turn down</Button> : null}
                            {opened.canWithdraw ? <Button variant='quiet' disabled={busy} onClick={() => act('returns/return/withdraw', { returnId: opened._id })}>Withdraw</Button> : null}
                            {opened.canFinish ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); if (opened.refund?.method === 'cash' && opened.amount > 0) setFinishing({ ret: opened, till: opened.refund.till || null }); else act('returns/return/finish', { returnId: opened._id }) }}>Finish</Button> : null}
                            <Button disabled={busy} onClick={() => returnPdf(opened)}><IoDownloadOutline /> Return note PDF</Button>
                        </div>
                    )}
                >
                    {opened.applyError ? <Notice tone='warn' title='Not finished'>{`${opened.applyError} Press Finish once that is put right.`}</Notice> : null}
                    <dl className='ret-facts'>
                        <div><dt>Order</dt><dd>{orderLink(opened.orderNumber)}</dd></div>
                        <div><dt>Sales point</dt><dd>{opened.salesPoint || '-'}</dd></div>
                        <div><dt>Refund</dt><dd>{`${money(opened.amount)}, ${methodName(opened.refund?.method)}${opened.refund?.receipt ? `, ref ${opened.refund.receipt}` : ''}`}</dd></div>
                        {opened.voucherNo ? <div><dt>Store credit</dt><dd>{`${opened.voucherNo}, code ${opened.voucherCode}`}</dd></div> : null}
                        {opened.customerName || opened.customerPhone ? <div><dt>Customer</dt><dd>{[opened.customerName, opened.customerPhone].filter(Boolean).join(', ')}</dd></div> : null}
                        <div><dt>Reason</dt><dd>{opened.reason}</dd></div>
                        <div><dt>Dated</dt><dd>{opened.postingDate}</dd></div>
                        {opened.pointsBack ? <div><dt>Points taken back</dt><dd>{opened.pointsBack}</dd></div> : null}
                    </dl>
                    <h3 className='ux-section'>Goods</h3>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-num'>Quantity</th><th className='is-num'>Unit price</th><th className='is-num'>Amount</th><th>Goes</th><th>From</th></tr></thead>
                            <tbody>
                                {opened.lines.map((l) => (
                                    <tr key={l.productId}>
                                        <td>{`${l.name} (${l.productId})`}</td>
                                        <td className='is-num'>{l.quantity}</td>
                                        <td className='is-num'>{money(l.unitPrice)}</td>
                                        <td className='is-num'>{money(l.amount)}</td>
                                        <td>{l.restock === 'damage' ? 'Written off as damaged' : 'Back to stock'}</td>
                                        <td>{(l.parts || []).map((p) => `${p.location} (${p.quantity})`).join(', ')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    <h3 className='ux-section'>Approvals and history</h3>
                    <ul className='ret-history'>
                        {(opened.approvals || []).map((a) => <li key={`${a.by}-${a.level}`}>{`Approved at rank ${a.level} by ${who(a.by)}, ${when(a.at)}${a.note ? `: ${a.note}` : ''}`}</li>)}
                        {opened.decisionNote ? <li>{`Turned down by ${who(opened.decidedBy)}: ${opened.decisionNote}`}</li> : null}
                        {(opened.history || []).slice().reverse().map((h, i) => <li key={i}>{`${when(h.at)}: ${h.action}${h.note ? `, ${h.note}` : ''} by ${who(h.by)}`}</li>)}
                    </ul>
                </SlideOver>
            ) : null}

            {returning ? (
                <ReturnForm
                    initial={returning}
                    busy={busy}
                    problem={problem}
                    onFind={(orderNumber) => ask('returns/order/find', { orderNumber })}
                    onTills={() => ask('returns/tills')}
                    who={who}
                    onClose={() => setReturning(null)}
                    onSave={(body) => act('returns/return/save', body, (resp) => {
                        setReturning(null)
                        if (resp.voucherCode) setMade({ voucherNo: resp.voucherNo, code: resp.voucherCode, amount: null, holderName: body.customerName || '', expiresOn: '' })
                    })}
                />
            ) : null}
            {selling ? (
                <VoucherForm
                    payMethods={data?.payMethods || []}
                    busy={busy}
                    problem={problem}
                    onClose={() => setSelling(false)}
                    onSave={(body) => act('returns/voucher/issue', body, (resp) => {
                        setSelling(false)
                        setMade({ voucherNo: resp.voucherNo, code: resp.code, amount: body.amount, holderName: body.holderName, expiresOn: body.expiresOn })
                    })}
                />
            ) : null}
            {made ? (
                <Dialog
                    title={`Voucher ${made.voucherNo}`}
                    onClose={() => setMade(null)}
                    footer={<><Button onClick={() => voucherPdf({ ...made, amount: made.amount ?? (data?.vouchers || []).find((v) => v.voucherNo === made.voucherNo)?.amount })}><IoDownloadOutline /> Voucher slip PDF</Button><Button variant='primary' onClick={() => setMade(null)}>Done</Button></>}
                >
                    <p>Give the customer this code. Whoever has it can spend the voucher at the till.</p>
                    <p className='ret-big-code'>{made.code}</p>
                </Dialog>
            ) : null}
            {decide ? (
                <Dialog
                    title={`${decide.approve ? 'Approve' : 'Turn down'} ${decide.ret.returnNo}`}
                    onClose={() => setDecide(null)}
                    onSubmit={() => act('returns/return/decide', { returnId: decide.ret._id, approve: decide.approve, note: decide.note }, () => setDecide(null))}
                    footer={<><Button onClick={() => setDecide(null)}>Cancel</Button><Button type='submit' variant={decide.approve ? 'primary' : 'danger'} disabled={busy}>{decide.approve ? 'Approve' : 'Turn down'}</Button></>}
                >
                    {problem ? <Notice tone='warn' title='Not done'><span role='alert'>{problem}</span></Notice> : null}
                    <p>{`${money(decide.ret.amount)} back by ${methodName(decide.ret.refund?.method)} for order ${decide.ret.orderNumber}. ${decide.approve ? 'Approved at the final rank, the stock comes back and the refund posts at once.' : ''}`}</p>
                    <Field label={decide.approve ? 'Note (optional)' : 'Why it is turned down'}><textarea value={decide.note} maxLength={500} rows={3} onChange={(e) => setDecide((d) => ({ ...d, note: e.target.value }))} /></Field>
                </Dialog>
            ) : null}
            {finishing ? (
                <Dialog
                    title={`Finish ${finishing.ret.returnNo}`}
                    onClose={() => setFinishing(null)}
                    onSubmit={() => act('returns/return/finish', { returnId: finishing.ret._id, ...(finishing.till ? { till: finishing.till } : {}) }, () => setFinishing(null))}
                    footer={<><Button onClick={() => setFinishing(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || !finishing.till}>Finish and pay out</Button></>}
                >
                    {problem ? <Notice tone='warn' title='Not finished'><span role='alert'>{problem}</span></Notice> : null}
                    <p>{`${money(finishing.ret.amount)} in cash goes back to the customer. It comes off the expected cash of the till you pick.`}</p>
                    <TillPicker load={() => ask('returns/tills')} who={who} value={finishing.till} onChange={(till) => setFinishing((f) => ({ ...f, till }))} />
                </Dialog>
            ) : null}
            {adjusting ? (
                <Dialog
                    title={`Change points for ${adjusting.account.name} (${adjusting.account.accountNo})`}
                    onClose={() => setAdjusting(null)}
                    onSubmit={() => act('returns/loyalty/adjust', { accountNo: adjusting.account.accountNo, points: Number(adjusting.points), reason: adjusting.reason, key: adjusting.key }, () => setAdjusting(null))}
                    footer={<><Button onClick={() => setAdjusting(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save the points</Button></>}
                >
                    {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
                    <p>{`${Number(adjusting.account.points || 0).toLocaleString()} points now. The change posts to the ledger between points given and points owed.`}</p>
                    <Field label='Points' hint='A plain number adds points; a minus number such as -50 takes them off.'><input type='number' step='1' inputMode='numeric' value={adjusting.points} onChange={(e) => setAdjusting((d) => ({ ...d, points: e.target.value }))} required /></Field>
                    <Field label='Why'><textarea rows={2} maxLength={300} value={adjusting.reason} onChange={(e) => setAdjusting((d) => ({ ...d, reason: e.target.value }))} required /></Field>
                    {(adjusting.account.movements || []).length ? (
                        <>
                            <h3 className='ux-section'>Last changes</h3>
                            <ul className='ret-history'>
                                {adjusting.account.movements.slice(-10).reverse().map((m) => <li key={m.key}>{`${when(m.at)}: ${m.type} ${m.points > 0 ? '+' : ''}${m.points || 0} points${m.orderNumber ? `, order ${m.orderNumber}` : ''}${m.note ? `, ${m.note}` : ''} by ${who(m.by)}`}</li>)}
                            </ul>
                        </>
                    ) : null}
                </Dialog>
            ) : null}
            {account ? (
                <Dialog
                    title={`Change ${account.name} (${account.accountNo})`}
                    onClose={() => setAccount(null)}
                    onSubmit={() => act('returns/loyalty/save', { accountNo: account.accountNo, name: account.name, phone: account.phone, status: account.status }, () => setAccount(null))}
                    footer={<><Button onClick={() => setAccount(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save</Button></>}
                >
                    {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
                    <Field label='Name'><input value={account.name} maxLength={120} onChange={(e) => setAccount((a) => ({ ...a, name: e.target.value }))} /></Field>
                    <Field label='Phone'><input type='tel' value={account.phone} maxLength={30} onChange={(e) => setAccount((a) => ({ ...a, phone: e.target.value }))} /></Field>
                    <Field label='State' hint='A closed account cannot earn or use points. Its points are kept.'>
                        <select value={account.status} onChange={(e) => setAccount((a) => ({ ...a, status: e.target.value }))}>
                            <option value='active'>In use</option>
                            <option value='closed'>Closed</option>
                        </select>
                    </Field>
                </Dialog>
            ) : null}
        </main>
    )
}

/**
 * The open till a cash refund is paid from. Its session's expected cash
 * comes down by the refund (wageserver POS/openSessionSales.js).
 */
export const TillPicker = ({ load, who, value, onChange }) => {
    const [tills, setTills] = useState(null)
    const [problem, setProblem] = useState('')
    useEffect(() => {
        let live = true
        load().then((resp) => {
            if (!live) return
            if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The open tills could not be loaded.'); setTills([]); return }
            setTills(resp.tills || [])
            const still = value && (resp.tills || []).some((t) => t.employeeId === value.employeeId && t.start === value.start)
            if (!still) onChange(resp.tills?.length === 1 ? resp.tills[0] : null)
        })
        return () => { live = false }
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const keyOf = (till) => (till ? `${till.employeeId}|${till.start}` : '')
    if (tills === null) return <Loading label='Loading the open tills' rows={1} />
    return (
        <>
            <Field label='Cash comes from the till of' hint='Only tills with an open session. The refund comes off what that session is expected to hold.'>
                <select value={keyOf(value)} onChange={(e) => onChange(tills.find((t) => keyOf(t) === e.target.value) || null)}>
                    <option value=''>Pick a till</option>
                    {tills.map((t) => <option key={keyOf(t)} value={keyOf(t)}>{`${who(t.employeeId)}${t.wrh ? `, ${t.wrh}` : ''}, since ${when(t.start)}`}</option>)}
                </select>
            </Field>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            {!problem && !tills.length ? <Notice tone='warn'>No till has an open session. Start one at the till, or refund another way.</Notice> : null}
        </>
    )
}

export const ReturnForm = ({ initial, busy, problem, onFind, onTills, who = (x) => x, onClose, onSave }) => {
    const [orderNumber, setOrderNumber] = useState(initial.orderNumber || '')
    const [found, setFound] = useState(null)
    const [finding, setFinding] = useState(false)
    const [findProblem, setFindProblem] = useState('')
    const [lines, setLines] = useState({})
    const [reason, setReason] = useState('')
    const [method, setMethod] = useState('')
    const [receipt, setReceipt] = useState('')
    const [customerName, setCustomerName] = useState('')
    const [customerPhone, setCustomerPhone] = useState('')
    const [key] = useState(freshKey)
    const [till, setTill] = useState(null)

    const find = async (number = orderNumber) => {
        if (!number.trim()) { setFindProblem('Type the order number from the receipt.'); return }
        setFinding(true)
        setFindProblem('')
        const resp = await onFind(number.trim())
        setFinding(false)
        if (resp?.err || !resp?.ok) { setFound(null); setFindProblem(resp?.mess || 'The order could not be found.'); return }
        setFound(resp)
        setLines({})
        setMethod(resp.order.paidWith[0] || STORE_CREDIT)
    }
    useEffect(() => { if (initial.auto && initial.orderNumber) find(initial.orderNumber) }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const chosen = (found?.lines || []).map((line) => ({ ...line, ...(lines[line.productId] || {}) })).filter((line) => Number(line.quantity) > 0)
    const amount = chosen.reduce((sum, line) => sum + Number(line.quantity) * line.unitPrice, 0)
    const setLine = (productId, change) => setLines((was) => ({ ...was, [productId]: { quantity: '', restock: 'stock', ...was[productId], ...change } }))
    const save = () => onSave({
        key,
        orderNumber: found.order.orderNumber,
        reason,
        lines: chosen.map((line) => ({ productId: line.productId, quantity: Number(line.quantity), restock: line.restock || 'stock' })),
        refund: { method, ...(receipt ? { receipt } : {}), ...(method === 'cash' && till ? { till } : {}) },
        customerName,
        customerPhone,
    })
    return (
        <Dialog
            wide
            title='New return'
            onClose={onClose}
            onSubmit={found ? save : () => find()}
            footer={found
                ? <><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || !chosen.length}>{amount > 0 ? `Return and refund ${money(amount)}` : 'Save the return'}</Button></>
                : <><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={finding}><IoSearch /> Find the order</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
            <Field label='Order number' hint='From the customer receipt.'>
                <input value={orderNumber} maxLength={60} onChange={(e) => { setOrderNumber(e.target.value); if (found) setFound(null) }} />
            </Field>
            {findProblem ? <Notice tone='warn' title='Not found'><span role='alert'>{findProblem}</span></Notice> : null}
            {finding ? <Loading label='Finding the order' rows={2} /> : null}
            {found ? (
                <>
                    <dl className='ret-facts'>
                        <div><dt>Order</dt><dd>{found.order.orderNumber}</dd></div>
                        <div><dt>Sales point</dt><dd>{found.order.salesPoint || '-'}</dd></div>
                        <div><dt>Paid</dt><dd>{`${money(found.order.total)}, ${when(found.order.paidAt)}`}</dd></div>
                        <div><dt>Paid with</dt><dd>{[...found.order.paidWith.map(methodName), found.order.voucher ? `voucher ${found.order.voucher.voucherNo}` : '', found.order.folio ? `folio ${found.order.folio.folioNo}` : ''].filter(Boolean).join(', ') || 'Nothing recorded'}</dd></div>
                        {found.refunded > 0 ? <div><dt>Already refunded or waiting</dt><dd>{money(found.refunded)}{found.earlier.length ? ` (${found.earlier.map((r) => r.returnNo).join(', ')})` : ''}</dd></div> : null}
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-num'>Sold</th><th className='is-num'>Can come back</th><th className='is-num'>Unit price</th><th>Quantity back</th><th>Goes</th></tr></thead>
                            <tbody>
                                {found.lines.map((line) => (
                                    <tr key={line.productId}>
                                        <td>{`${line.name} (${line.productId})`}{line.delivered < line.sold ? <small className='ret-sub'>{`${line.delivered} delivered`}</small> : null}</td>
                                        <td className='is-num'>{line.sold}</td>
                                        <td className='is-num'>{line.returnable}</td>
                                        <td className='is-num'>{money(line.unitPrice)}</td>
                                        <td><input className='ux-input ret-qty' type='number' min='0' max={line.returnable} step='any' inputMode='decimal' aria-label={`Quantity of ${line.name} back`} disabled={!(line.returnable > 0)} value={lines[line.productId]?.quantity || ''} onChange={(e) => setLine(line.productId, { quantity: e.target.value })} /></td>
                                        <td>
                                            <select aria-label={`Where ${line.name} goes`} disabled={!(line.returnable > 0)} value={lines[line.productId]?.restock || 'stock'} onChange={(e) => setLine(line.productId, { restock: e.target.value })}>
                                                <option value='stock'>Back to stock</option>
                                                <option value='damage'>Damaged, write off</option>
                                            </select>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    <div className='ret-form'>
                        <Field label='Why it came back' wide><textarea rows={2} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Field>
                        {amount > 0 ? (
                            <Field label='Refund by' hint='A method the order was paid with, or store credit as a voucher.'>
                                <select value={method} onChange={(e) => setMethod(e.target.value)}>
                                    {found.order.paidWith.map((m) => <option key={m} value={m}>{methodName(m)}</option>)}
                                    <option value={STORE_CREDIT}>Store credit (voucher)</option>
                                </select>
                            </Field>
                        ) : null}
                        {amount > 0 && method === 'cash' && onTills ? <TillPicker load={onTills} who={who} value={till} onChange={setTill} /> : null}
                        {amount > 0 && method !== STORE_CREDIT && method !== 'cash' ? <Field label='Refund reference'><input value={receipt} maxLength={80} onChange={(e) => setReceipt(e.target.value)} /></Field> : null}
                        {amount > 0 && method === STORE_CREDIT ? (
                            <>
                                <Field label='Customer name' hint='Printed on the voucher.'><input value={customerName} maxLength={120} onChange={(e) => setCustomerName(e.target.value)} /></Field>
                                <Field label='Customer phone'><input type='tel' value={customerPhone} maxLength={30} onChange={(e) => setCustomerPhone(e.target.value)} /></Field>
                            </>
                        ) : null}
                    </div>
                    {amount > 0 ? <p className='ux-note'>{`${money(amount)} goes back. The server works it out again from the order, and a refund above the amount set in Settings waits for approval.`}</p> : null}
                </>
            ) : null}
        </Dialog>
    )
}

export const VoucherForm = ({ payMethods, busy, problem, onClose, onSave }) => {
    const [amount, setAmount] = useState('')
    const [holderName, setHolderName] = useState('')
    const [phone, setPhone] = useState('')
    const [expiresOn, setExpiresOn] = useState('')
    const [payments, setPayments] = useState([{ payPoint: payMethods.includes('cash') ? 'cash' : payMethods[0] || '', amount: '', receipt: '' }])
    const [key] = useState(freshKey)
    const setPayment = (at, change) => setPayments((was) => was.map((p, i) => (i === at ? { ...p, ...change } : p)))
    const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
    return (
        <Dialog
            wide
            title='Sell a voucher'
            onClose={onClose}
            onSubmit={() => onSave({ key, amount: Number(amount), holderName, phone, expiresOn, payments: payments.map((p) => ({ payPoint: p.payPoint, amount: payments.length === 1 && !p.amount ? Number(amount) : Number(p.amount), receipt: p.receipt })) })}
            footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Sell the voucher</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not done'><span role='alert'>{problem}</span></Notice> : null}
            <div className='ret-form'>
                <Field label='Value'><input type='number' min='0' step='0.01' inputMode='decimal' value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
                <Field label='For' hint='Optional. Printed on the slip.'><input value={holderName} maxLength={120} onChange={(e) => setHolderName(e.target.value)} /></Field>
                <Field label='Phone' hint='Optional.'><input type='tel' value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} /></Field>
                <Field label='Expires' hint='Empty means no expiry.'><input type='date' value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} /></Field>
            </div>
            <h3 className='ux-section'>Paid by</h3>
            {payments.map((p, at) => (
                <div key={at} className='ret-pay'>
                    <Field label='Method'>
                        <select value={p.payPoint} onChange={(e) => setPayment(at, { payPoint: e.target.value })}>
                            {payMethods.map((m) => <option key={m} value={m}>{methodName(m)}</option>)}
                        </select>
                    </Field>
                    <Field label='Amount' hint={payments.length === 1 ? 'Empty takes the whole value.' : undefined}><input type='number' min='0' step='0.01' inputMode='decimal' value={p.amount} onChange={(e) => setPayment(at, { amount: e.target.value })} /></Field>
                    {p.payPoint !== 'cash' ? <Field label='Receipt or reference'><input value={p.receipt} maxLength={80} onChange={(e) => setPayment(at, { receipt: e.target.value })} /></Field> : <span />}
                    {payments.length > 1 ? <Button small variant='quiet' onClick={() => setPayments((was) => was.filter((_, i) => i !== at))}>Remove</Button> : <span />}
                </div>
            ))}
            <Button small disabled={payments.length >= 10} onClick={() => setPayments((was) => [...was, { payPoint: payMethods[0] || '', amount: '', receipt: '' }])}><IoAdd /> Split across another method</Button>
            {payments.length > 1 && Math.abs(paid - Number(amount || 0)) > 0.005 ? <p className='ux-note'>{`The payments come to ${money(paid)}, not ${money(Number(amount || 0))}.`}</p> : null}
        </Dialog>
    )
}

const SettingsForm = ({ settings, may, busy, onSave }) => {
    const [loyaltyOn, setLoyaltyOn] = useState(!!settings?.loyaltyOn)
    const [spendPerPoint, setSpendPerPoint] = useState(String(settings?.spendPerPoint ?? 100))
    const [pointValue, setPointValue] = useState(String(settings?.pointValue ?? 1))
    const [above, setAbove] = useState(String(settings?.refundApprovalAbove ?? 0))
    return (
        <div className='ret-settings'>
            {may.loyalty ? (
                <section>
                    <h3 className='ux-section'>Loyalty</h3>
                    <div className='ret-form'>
                        <Field label='Loyalty'>
                            <label className='ret-tick'><input type='checkbox' checked={loyaltyOn} onChange={(e) => setLoyaltyOn(e.target.checked)} /> Customers earn and use points at the till</label>
                        </Field>
                        <Field label='Spent for one point' hint='What a customer spends at the till to earn one point.'><input type='number' min='0' step='0.01' value={spendPerPoint} onChange={(e) => setSpendPerPoint(e.target.value)} /></Field>
                        <Field label='One point is worth' hint='What one point pays off a bill. It cannot be more than what is spent to earn it.'><input type='number' min='0' step='0.01' value={pointValue} onChange={(e) => setPointValue(e.target.value)} /></Field>
                    </div>
                    <Button variant='primary' disabled={busy} onClick={() => onSave({ loyaltyOn, spendPerPoint: Number(spendPerPoint), pointValue: Number(pointValue) })}>Save the loyalty rules</Button>
                </section>
            ) : null}
            {may.threshold ? (
                <section>
                    <h3 className='ux-section'>Refund approval</h3>
                    <div className='ret-form'>
                        <Field label='Refunds above this need approval' hint='0 means every refund waits for the approvers in Settings, Approval Rules, Returns. Someone at the final rank has theirs approved at once.'>
                            <input type='number' min='0' step='0.01' value={above} onChange={(e) => setAbove(e.target.value)} />
                        </Field>
                    </div>
                    <Button variant='primary' disabled={busy} onClick={() => onSave({ refundApprovalAbove: Number(above) })}>Save the approval amount</Button>
                </section>
            ) : null}
        </div>
    )
}

export default withPlace(Returns)
