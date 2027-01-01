import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { countOf, money } from '../Attendance/attendanceFields'
import { generatePDF } from '../../utils/exportUtils'
import { fitsIndustry } from '../Shared/industryFit'
import { folioWordsFor } from './folioWords'
import { layoutOfCompany, wordFor } from '../Shared/industryLayout'
import { CostLinePicker, CostLineWords, useCostLines } from '../Shared/costLines'
import './Folios.css'

/**
 * Folios (server: wageserver UserModule/Folios/folios.js).
 *
 * An open account for a guest, patient, student, table tab or company that
 * collects charges until it is settled. Charges come from the till's Charge
 * to folio and from this page. The server checks every limit, permission and
 * balance; this page only shows the buttons the overview says this person may
 * use. Nothing is deleted: a wrong charge or settlement is reversed by a
 * correction that goes up Approval Rules, Folios, Correct folio lines.
 */
const HERE = 'Folios'
const KIND_WORDS = { guest: 'Guest', patient: 'Patient', tab: 'Table tab', student: 'Student', company: 'Company', other: 'Other' }
const TYPE_WORDS = { charge: 'Charge', settlement: 'Settlement', 'transfer-out': 'Moved out', 'transfer-in': 'Moved in', correction: 'Correction' }
const STATES = {
    requested: { label: 'Waiting', tone: 'warn' },
    applying: { label: 'Being applied', tone: 'warn' },
    approved: { label: 'Approved', tone: 'good' },
    rejected: { label: 'Turned down', tone: 'bad' },
    withdrawn: { label: 'Withdrawn', tone: '' },
}
const today = () => new Date().toISOString().slice(0, 10)
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const holderOf = (folio) => `${folio.holderName}${folio.holderRef ? ` (${folio.holderRef})` : ''}`
// A press sent twice (a retry after a dropped reply) is taken once by the server.
const newKey = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
const EMPTY_FORM = { kind: 'guest', holderName: '', holderRef: '', phone: '', creditLimit: '', salesPoints: [], customerId: '', notes: '' }

const Folios = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, companyRecord, company, centralCompany, enabledModules } = useContext(ContextProvider)
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedFolio, from, back, done: doneFolio } = useAskedFor('folio')
    const { asked: askedGl, done: doneGl } = useAskedFor('openGlSource')

    const [tab, setTab] = useKept('tab', 'open')
    const [query, setQuery] = useKept('query', '')
    const [openId, setOpenId] = useKept('open', null)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [form, setForm] = useState(null) // { mode: 'open' | 'edit', values }
    const [action, setAction] = useState(null) // { kind: 'charge' | 'settle' | 'move' | 'correct' | 'decide', ... }
    const [folio, setFolio] = useState(null) // { folio, lines, corrections } of the open one
    const [folioFailed, setFolioFailed] = useState('')
    const turn = useRef(0)

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('folios/overview', { status: 'all' })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Folios could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
    }
    const loadFolio = async (id, by = null) => {
        setFolioFailed('')
        const resp = await ask('folios/get', by || { folioId: id })
        if (resp?.err || !resp?.ok) { setFolio(null); setFolioFailed(resp?.mess || 'The folio could not be loaded.'); return null }
        setFolio(resp)
        return resp
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (openId) loadFolio(openId); else setFolio(null) }, [openId]) // eslint-disable-line react-hooks/exhaustive-deps

    // A folio number opened from another module (?folio=FOL-000001), or a
    // ledger line opened from Journals (?openGlSource=FolioLines:<line id>).
    useEffect(() => {
        if (!askedFolio) return
        loadFolio(null, { folioNo: askedFolio }).then((resp) => {
            if (resp) setOpenId(resp.folio._id)
            else setProblem(`Folio ${askedFolio} could not be opened. It may not exist, or you do not have access to Folios.`)
            doneFolio()
        })
    }, [askedFolio]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const [kind, lineId] = String(askedGl || '').split(':')
        if (kind !== 'FolioLines' || !lineId) return
        loadFolio(null, { lineId }).then((resp) => {
            if (resp) setOpenId(resp.folio._id)
            else setProblem('That folio line could not be opened. It may not exist, or you do not have access to Folios.')
            doneGl()
        })
    }, [askedGl]) // eslint-disable-line react-hooks/exhaustive-deps

    const act = async (path, body, after) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return false }
        say(resp.mess || 'Done.')
        if (after) after(resp)
        await load()
        if (openId) await loadFolio(openId)
        return true
    }

    const may = data?.may || {}
    // The permission that makes a kind of line is the one that posts or corrects
    // it, the same rule the server applies.
    const mayMake = (line) => {
        const kind = line.type === 'correction' ? (folio?.lines || []).find((other) => other._id === line.correctsLineId)?.type : line.type
        if (kind === 'charge') return !!may.charge
        if (kind === 'settlement') return !!may.settle
        if (kind === 'transfer-out' || kind === 'transfer-in') return !!may.transfer
        return !!may.open
    }
    const folios = useMemo(() => data?.folios || [], [data])
    const corrections = data?.corrections || []
    const waiting = corrections.filter((r) => r.status === 'requested' || r.status === 'applying')
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return folios
            .filter((f) => tab === 'all' || f.status === tab)
            .filter((f) => !words || `${f.folioNo} ${f.holderName} ${f.holderRef} ${f.phone} ${f.customerName}`.toLowerCase().includes(words))
    }, [folios, tab, query])

    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])

    const statement = async () => {
        if (!folio) return
        let running = 0
        const rows = folio.lines.map((line) => {
            running += line.amount
            return {
                date: line.postingDate,
                what: `${TYPE_WORDS[line.type] || line.type}: ${line.description}${line.corrected ? ' (corrected)' : ''}`,
                charge: line.amount > 0 ? money(line.amount) : '',
                paid: line.amount < 0 ? money(-line.amount) : '',
                balance: money(running),
            }
        })
        const columns = [
            { name: 'Date', reference: 'date' },
            { name: 'Item', reference: 'what' },
            { name: 'Charged', reference: 'charge', numeric: true },
            { name: 'Paid or moved', reference: 'paid', numeric: true },
            { name: 'Balance', reference: 'balance', numeric: true },
        ]
        const made = await generatePDF(rows, columns, companyInfo, `To ${today()}`, `Folio ${folio.folio.folioNo} statement`, { For: holderOf(folio.folio), Owing: money(folio.folio.balance) })
        if (made !== false) say('Statement downloaded.')
    }

    // ---------- links to other modules ----------
    const sourceLink = (line) => {
        const src = line.source || {}
        if (src.kind === 'pos' && src.orderNumber) {
            const go = linkTo('pos', { openGlSource: `Orders:${src.orderNumber}` }, HERE)
            return go ? <button type='button' className='ux-row-button fol-inline' onClick={go}>{`Order ${src.orderNumber}`}</button> : `Order ${src.orderNumber}`
        }
        if (src.kind === 'company' && src.invoiceNo) {
            const go = linkTo('business-partners', { doc: src.invoiceNo }, HERE)
            return go ? <button type='button' className='ux-row-button fol-inline' onClick={go}>{`Invoice ${src.invoiceNo}`}</button> : `Invoice ${src.invoiceNo}`
        }
        const otherId = src.toFolioId || src.fromFolioId
        const otherNo = src.toFolioNo || src.fromFolioNo
        if (otherId) return <button type='button' className='ux-row-button fol-inline' onClick={() => setOpenId(otherId)}>{`Folio ${otherNo}`}</button>
        if (src.requestNo) return src.requestNo
        return ''
    }

    // A school calls these student accounts, a hotel guest folios (the industry's words).
    const words = { ...folioWordsFor(centralCompany), till: fitsIndustry(centralCompany, enabledModules).part('till') }
    const anywhere = words.till ? 'Any till' : 'Anywhere'
    const pageTitle = wordFor(layoutOfCompany(centralCompany), 'folios', 'Folios')
    if (!data && failed) return <main className='ux fol'><SectionHead title={pageTitle} /><Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></main>

    const opened = folio?.folio
    const panelOpen = !!openId
    return (
        <main className='ux fol'>
            <SectionHead
                title={pageTitle}
                description={`Open accounts for ${words.people}. Charges collect on a folio until it is settled.`}
                actions={(
                    <>
                        {from && !panelOpen ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        {may.open ? <Button variant='primary' onClick={() => { setProblem(''); setForm({ mode: 'open', values: { ...EMPTY_FORM, kind: words.kinds?.[0] || EMPTY_FORM.kind, salesPoints: [] } }) }}><IoAdd /> Open a folio</Button> : null}
                    </>
                )}
            />
            {problem && !form && !action ? <div className='ux-message'><Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {failed && data ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Open folios' value={data ? String(data.totals.open.count) : ''} loading={!data} note={data ? `${money(data.totals.open.balance)} owed` : ''} onOpen={data ? () => setTab('open') : undefined} openLabel='Show the open folios' />
                <Stat label='Closed folios' value={data ? String(data.totals.closed.count) : ''} loading={!data} onOpen={data ? () => setTab('closed') : undefined} openLabel='Show the closed folios' />
                <Stat label='Corrections waiting' value={String(waiting.length)} loading={!data} tone={waiting.some((r) => r.canDecide) ? 'warn' : ''} note={waiting.some((r) => r.canDecide) ? `${waiting.filter((r) => r.canDecide).length} for you to decide` : 'Nothing for you to decide'} onOpen={data ? () => setTab('corrections') : undefined} openLabel='Show the corrections' />
            </div>

            <Tabs
                label='What to show'
                items={[
                    ...(may.see !== false ? [{ key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }, { key: 'all', label: 'All' }] : []),
                    { key: 'corrections', label: `Corrections (${corrections.length})` },
                ]}
                value={tab}
                onChange={setTab}
            />

            {!data ? <Card><Loading label='Loading folios' rows={5} /></Card> : tab === 'corrections' ? (
                <Card flush title='Corrections' description='A wrong charge or settlement is reversed by a correction line, never deleted. Each correction waits for the approvers set in Settings, Approval Rules, Folios.'>
                    {corrections.length ? (
                        <Paged rows={corrections} label='Corrections' size={10}>{(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Request</th><th>Folio</th><th>Line</th><th>Why</th><th>Asked by</th><th>Approvals</th><th>State</th><th><span className='fol-sr'>Actions</span></th></tr></thead>
                                    <tbody>
                                        {page.map((r) => (
                                            <tr key={r._id}>
                                                <td className='ux-id'>{r.requestNo}<small className='fol-sub'>{when(r.requestedAt)}</small></td>
                                                <td><button type='button' className='ux-row-button' onClick={() => setOpenId(r.folioId)}>{r.folioNo}</button></td>
                                                <td>{`${TYPE_WORDS[r.line.type] || r.line.type} of ${money(Math.abs(r.line.amount))} on ${r.line.postingDate}`}<small className='fol-sub'>{r.line.description}</small></td>
                                                <td>{r.reason}{r.decisionNote ? <small className='fol-sub'>{`Decision: ${r.decisionNote}`}</small> : null}</td>
                                                <td>{who(r.requestedBy)}</td>
                                                <td>{r.approvals.length ? r.approvals.map((a) => <div key={`${a.by}-${a.level}`}>{`Rank ${a.level}: ${who(a.by)}, ${when(a.at)}`}</div>) : 'None yet'}</td>
                                                <td><Tag tone={STATES[r.status]?.tone}>{STATES[r.status]?.label || r.status}</Tag>{r.decidedBy && r.status !== 'requested' ? <small className='fol-sub'>{`By ${who(r.decidedBy)}, ${when(r.decidedAt)}`}</small> : null}</td>
                                                <td className='is-end'>
                                                    <span className='fol-actions'>
                                                        {r.canDecide ? <Button small variant='primary' disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'decide', request: r, approve: true, note: '' }) }}>Approve</Button> : null}
                                                        {r.canDecide ? <Button small disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'decide', request: r, approve: false, note: '' }) }}>Turn down</Button> : null}
                                                        {r.canWithdraw ? <Button small variant='quiet' disabled={busy} onClick={() => act('folios/correction/withdraw', { requestId: r._id })}>Withdraw</Button> : null}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        )}</Paged>
                    ) : <Empty title='No corrections yet'>Ask for one from a charge or settlement on a folio.</Empty>}
                </Card>
            ) : (
                <Card flush>
                    <div className='ux-toolbar'>
                        <SearchBox label='Find a folio' placeholder={`Folio number, ${words.find} or phone`} value={query} onChange={(e) => setQuery(e.target.value)} />
                        <span className='ux-count' role='status'>{countOf(shown.length, 'folio', 'folios')}</span>
                    </div>
                    {shown.length ? (
                        <Paged rows={shown} label='Folios' size={20} resetKey={`${tab}|${query}`}>{(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Folio</th><th>For</th><th>Kind</th><th className='is-num'>Owes</th><th className='is-num'>Limit</th><th>Charged from</th><th>Opened</th><th>State</th></tr></thead>
                                    <tbody>
                                        {page.map((f) => (
                                            <tr key={f._id} onClick={() => setOpenId(f._id)}>
                                                <td className='ux-id'><button type='button' className='ux-row-button'>{f.folioNo}</button></td>
                                                <td>{holderOf(f)}{f.customerName ? <small className='fol-sub'>{f.customerName}</small> : null}</td>
                                                <td>{KIND_WORDS[f.kind] || f.kind}</td>
                                                <td className='is-num'>{money(f.balance)}</td>
                                                <td className='is-num'>{f.creditLimit > 0 ? money(f.creditLimit) : 'No limit'}{f.available !== null && f.available < f.creditLimit * 0.1 ? <small className='fol-sub'>{`${money(f.available)} left`}</small> : null}</td>
                                                <td>{f.salesPoints.length ? f.salesPoints.join(', ') : anywhere}</td>
                                                <td>{who(f.openedBy)}<small className='fol-sub'>{when(f.openedAt)}</small></td>
                                                <td><Tag tone={f.status === 'open' ? 'good' : ''}>{f.status === 'open' ? 'Open' : 'Closed'}</Tag>{f.closedAt ? <small className='fol-sub'>{`Closed ${when(f.closedAt)}`}</small> : null}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        )}</Paged>
                    ) : <Empty title={query ? 'No folio matches that' : 'No folios here yet'}>{may.open ? 'Use Open a folio to start one.' : 'Someone with Open folios starts them.'}</Empty>}
                </Card>
            )}

            {panelOpen ? (
                <SlideOver
                    wide
                    title={opened ? `Folio ${opened.folioNo}` : 'Folio'}
                    subtitle={opened ? `${holderOf(opened)}, ${KIND_WORDS[opened.kind] || opened.kind}` : ''}
                    onClose={() => { setOpenId(null); setFolio(null) }}
                    footer={opened ? (
                        <div className='fol-panel-actions'>
                            {opened.status === 'open' && may.charge ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'charge', amount: '', description: '', postingDate: today(), key: newKey() }) }}>Charge</Button> : null}
                            {opened.status === 'open' && may.settle && opened.balance > 0 ? <Button variant='primary' disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'settle', payments: [{ payPoint: data.payMethods[0] || '', amount: String(opened.balance), receipt: '' }], note: '', postingDate: today(), key: newKey() }) }}>Take payment</Button> : null}
                            {opened.status === 'open' && may.transfer && opened.balance > 0 ? <Button disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'move', to: 'folio', targetFolioId: '', customerId: '', amount: String(opened.balance), note: '', key: newKey() }) }}>Move balance</Button> : null}
                            {may.open ? <Button disabled={busy} onClick={() => { setProblem(''); setForm({ mode: 'edit', values: { ...EMPTY_FORM, ...opened, creditLimit: opened.creditLimit > 0 ? String(opened.creditLimit) : '' } }) }}>Edit details</Button> : null}
                            <Button disabled={busy || !folio} onClick={statement}><IoDownloadOutline /> Statement PDF</Button>
                            {may.open && opened.status === 'open' ? <Button variant='quiet' disabled={busy} onClick={() => act('folios/close', { folioId: opened._id })}>Close folio</Button> : null}
                            {may.open && opened.status === 'closed' ? <Button variant='quiet' disabled={busy} onClick={() => act('folios/reopen', { folioId: opened._id })}>Open again</Button> : null}
                        </div>
                    ) : null}
                >
                    {problem && !form && !action ? <Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice> : null}
                    {!folio && folioFailed ? <LoadFailed onRetry={() => loadFolio(openId)}>{folioFailed}</LoadFailed> : null}
                    {!folio && !folioFailed ? <Loading label='Loading the folio' rows={4} /> : null}
                    {opened ? (
                        <>
                            <div className='ux-stats'>
                                <Stat label='Owes' value={money(opened.balance)} tone={opened.balance > 0 ? 'warn' : ''} />
                                <Stat label='Charged' value={money(opened.charged)} />
                                <Stat label='Paid or moved' value={money(opened.settled)} />
                                <Stat label='Limit' value={opened.creditLimit > 0 ? money(opened.creditLimit) : 'No limit'} note={opened.available !== null ? `${money(opened.available)} left` : ''} />
                            </div>
                            <dl className='fol-facts'>
                                <div><dt>Charged from</dt><dd>{opened.salesPoints.length ? opened.salesPoints.join(', ') : anywhere}</dd></div>
                                {opened.phone ? <div><dt>Phone</dt><dd>{opened.phone}</dd></div> : null}
                                {opened.customerName ? <div><dt>Company</dt><dd>{opened.customerName}</dd></div> : null}
                                <div><dt>Opened</dt><dd>{`${who(opened.openedBy)}, ${when(opened.openedAt)}`}</dd></div>
                                {opened.closedAt ? <div><dt>Closed</dt><dd>{`${who(opened.closedBy)}, ${when(opened.closedAt)}`}</dd></div> : null}
                                {opened.notes ? <div><dt>Notes</dt><dd>{opened.notes}</dd></div> : null}
                            </dl>
                            <h3 className='ux-section'>Lines</h3>
                            {folio.lines.length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Date</th><th>What</th><th>From</th><th>By</th><th className='is-num'>Amount</th><th>Ledger</th><th><span className='fol-sr'>Actions</span></th></tr></thead>
                                        <tbody>
                                            {folio.lines.map((line) => (
                                                <tr key={line._id} className={line.corrected ? 'is-corrected' : ''}>
                                                    <td>{line.postingDate}<small className='fol-sub'>{when(line.at)}</small></td>
                                                    <td>
                                                        <strong>{TYPE_WORDS[line.type] || line.type}</strong> {line.description}
                                                        {line.payments.length ? <small className='fol-sub'>{line.payments.map((p) => `${p.payPoint.toUpperCase()} ${money(p.amount)}${p.receipt ? `, receipt ${p.receipt}` : ''}`).join('; ')}</small> : null}
                                                        {line.costLines?.length ? <small className='fol-sub'><CostLineWords ids={line.costLines} /></small> : null}
                                                        {line.reason ? <small className='fol-sub'>{`Reason: ${line.reason}`}</small> : null}
                                                        {line.corrected ? <Tag>Corrected</Tag> : null}
                                                    </td>
                                                    <td>{sourceLink(line)}</td>
                                                    <td>{who(line.by)}</td>
                                                    <td className='is-num'>{money(line.amount)}</td>
                                                    <td>
                                                        {line.ledger === 'posted' ? <Tag tone='good'>Posted</Tag> : line.ledger === 'failed' ? <Tag tone='bad'>Not posted</Tag> : <span className='ux-muted'>{line.source?.kind === 'pos' ? 'With the order' : 'None needed'}</span>}
                                                        {line.ledger === 'failed' ? <small className='fol-sub'>{line.ledgerError}</small> : null}
                                                    </td>
                                                    <td className='is-end'>
                                                        <span className='fol-actions'>
                                                            {line.ledger === 'failed' && mayMake(line) ? <Button small disabled={busy} onClick={() => act('folios/repost', { lineId: line._id })}>Post to ledger</Button> : null}
                                                            {!line.corrected && ((line.type === 'charge' && line.source?.kind === 'manual' && may.charge) || (line.type === 'settlement' && may.settle)) ? <Button small variant='quiet' disabled={busy} onClick={() => { setProblem(''); setAction({ kind: 'correct', line, reason: '' }) }}>{may.final ? 'Correct' : 'Ask to correct'}</Button> : null}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            ) : <Empty title='Nothing on this folio yet'>{words.till ? 'Charges from the till and from here show up as lines.' : 'Each charge shows up as a line.'}</Empty>}
                        </>
                    ) : null}
                </SlideOver>
            ) : null}

            {form ? (
                <FolioForm words={words}
                    form={form}
                    data={data}
                    busy={busy}
                    problem={problem}
                    onClose={() => { setForm(null); setProblem('') }}
                    onSave={(values) => act(form.mode === 'open' ? 'folios/open' : 'folios/update', form.mode === 'open' ? values : { ...values, folioId: form.values._id }, (resp) => { setForm(null); if (form.mode === 'open' && resp.folio) setOpenId(resp.folio._id) })}
                />
            ) : null}

            {action ? (
                <ActionDialog
                    action={action}
                    setAction={setAction}
                    folio={opened}
                    data={data}
                    busy={busy}
                    problem={problem}
                    onClose={() => { setAction(null); setProblem('') }}
                    onSend={(path, body) => act(path, body, () => setAction(null))}
                />
            ) : null}
        </main>
    )
}

const FolioForm = ({ form, data, words, busy, problem, onClose, onSave }) => {
    const [values, setValues] = useState(form.values)
    const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }))
    const togglePoint = (name) => setValues((v) => ({ ...v, salesPoints: v.salesPoints.includes(name) ? v.salesPoints.filter((p) => p !== name) : [...v.salesPoints, name] }))
    const save = () => onSave({
        kind: values.kind,
        holderName: values.holderName,
        holderRef: values.holderRef,
        phone: values.phone,
        creditLimit: values.creditLimit === '' ? '' : Number(values.creditLimit),
        salesPoints: values.salesPoints,
        customerId: values.kind === 'company' ? values.customerId : '',
        notes: values.notes,
    })
    return (
        <Dialog
            title={form.mode === 'open' ? 'Open a folio' : `Edit folio ${form.values.folioNo}`}
            onClose={onClose}
            onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>{form.mode === 'open' ? 'Open the folio' : 'Save the folio'}</Button></>}
        >
            {problem ? <Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice> : null}
            <div className='fol-form'>
                {form.mode === 'open' ? (
                    <Field label='For'>
                        <select value={values.kind} onChange={set('kind')}>
                            {(words.kinds || data?.kinds || Object.keys(KIND_WORDS)).map((kind) => <option key={kind} value={kind}>{KIND_WORDS[kind] || kind}</option>)}
                        </select>
                    </Field>
                ) : null}
                <Field label='Name'><input value={values.holderName} maxLength={120} onChange={set('holderName')} required /></Field>
                <Field label={words.ref} hint={words.till ? 'What the till searches by, as well as the name.' : 'The folio can be found by it, as well as by the name.'}><input value={values.holderRef} maxLength={60} onChange={set('holderRef')} /></Field>
                <Field label='Phone'><input value={values.phone} maxLength={30} onChange={set('phone')} /></Field>
                {values.kind === 'company' ? (
                    <Field label='Company customer'>
                        <select value={values.customerId} onChange={set('customerId')}>
                            <option value=''>Choose a company</option>
                            {(data?.customers || []).map((c) => <option key={c._id} value={c._id}>{`${c.name} (${c.customerNo})`}</option>)}
                        </select>
                    </Field>
                ) : null}
                <Field label='Credit limit' hint='Leave empty for no limit. A charge that would go over it is refused.'><input type='number' min='0' step='0.01' value={values.creditLimit} onChange={set('creditLimit')} /></Field>
                {words.till || values.salesPoints.length ? <Field label='Tills that may charge it' hint='None ticked means any till.' wide>
                    <div className='fol-points'>
                        {(data?.salesPoints || []).map((name) => (
                            <label key={name} className='fol-point'><input type='checkbox' checked={values.salesPoints.includes(name)} onChange={() => togglePoint(name)} /> {name}</label>
                        ))}
                        {!(data?.salesPoints || []).length ? <span className='ux-muted'>No sales locations are set up in Settings, General Config, Warehouses.</span> : null}
                    </div>
                </Field> : null}
                <Field label='Notes' wide><textarea value={values.notes} maxLength={500} rows={2} onChange={set('notes')} /></Field>
            </div>
        </Dialog>
    )
}

const ActionDialog = ({ action, setAction, folio, data, busy, problem, onClose, onSend }) => {
    const costs = useCostLines()
    const set = (key) => (e) => setAction((a) => ({ ...a, [key]: e.target.value }))
    const footer = (label, run) => <><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy} onClick={(e) => { e.preventDefault(); run() }}>{label}</Button></>
    const errorBox = problem ? <Notice tone='warn' title='Not done'><span role='alert'>{problem}</span></Notice> : null

    if (action.kind === 'charge') {
        const run = () => onSend('folios/charge', { folioId: folio._id, amount: Number(action.amount), description: action.description, postingDate: action.postingDate, key: action.key, ...(action.costLines?.length ? { costLines: action.costLines } : {}) })
        return (
            <Dialog title={`Charge folio ${folio.folioNo}`} onClose={onClose} onSubmit={run} footer={footer('Charge it', run)}>
                {errorBox}
                <Field label='Amount'><input type='number' min='0.01' step='0.01' value={action.amount} onChange={set('amount')} required /></Field>
                <Field label='What it is for'><input value={action.description} maxLength={200} onChange={set('description')} required /></Field>
                <Field label='Charge date' hint='Before yesterday needs backlog access.'><input type='date' value={action.postingDate} onChange={set('postingDate')} /></Field>
                <CostLinePicker costs={costs} value={action.costLines} onChange={(costLines) => setAction((a) => ({ ...a, costLines }))} disabled={busy} />
                <p className='ux-note'>{folio.creditLimit > 0 ? `${money(folio.available)} is left of the ${money(folio.creditLimit)} limit.` : 'This folio has no limit.'}</p>
            </Dialog>
        )
    }
    if (action.kind === 'settle') {
        const total = action.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
        const setPay = (at, key) => (e) => setAction((a) => ({ ...a, payments: a.payments.map((p, i) => (i === at ? { ...p, [key]: e.target.value } : p)) }))
        const run = () => onSend('folios/settle', { folioId: folio._id, payments: action.payments.map((p) => ({ ...p, amount: Number(p.amount) })), note: action.note, postingDate: action.postingDate, key: action.key })
        return (
            <Dialog title={`Take payment on ${folio.folioNo}`} onClose={onClose} onSubmit={run} footer={footer(`Take ${money(total)}`, run)}>
                {errorBox}
                <p className='ux-note'>{`${folio.holderName} owes ${money(folio.balance)}. A payment cannot be more than that.`}</p>
                {action.payments.map((p, at) => (
                    <div className='fol-pay' key={at}>
                        <Field label='Paid by'>
                            <select value={p.payPoint} onChange={setPay(at, 'payPoint')}>
                                {data.payMethods.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
                            </select>
                        </Field>
                        <Field label='Amount'><input type='number' min='0.01' step='0.01' value={p.amount} onChange={setPay(at, 'amount')} /></Field>
                        <Field label='Receipt or reference' hint={p.payPoint === 'cash' ? 'Not needed for cash.' : 'Checked against receipts already used.'}><input value={p.receipt} maxLength={80} onChange={setPay(at, 'receipt')} /></Field>
                        {action.payments.length > 1 ? <Button small variant='quiet' onClick={() => setAction((a) => ({ ...a, payments: a.payments.filter((_, i) => i !== at) }))}>Remove</Button> : null}
                    </div>
                ))}
                {action.payments.length < 10 ? <Button small onClick={() => setAction((a) => ({ ...a, payments: [...a.payments, { payPoint: data.payMethods[0] || '', amount: '', receipt: '' }] }))}><IoAdd /> Split across another method</Button> : null}
                <Field label='Payment date'><input type='date' value={action.postingDate} onChange={set('postingDate')} /></Field>
                <Field label='Note'><input value={action.note} maxLength={200} onChange={set('note')} /></Field>
            </Dialog>
        )
    }
    if (action.kind === 'move') {
        const others = (data.folios || []).filter((f) => f.status === 'open' && f._id !== folio._id)
        const run = () => onSend('folios/transfer', { folioId: folio._id, to: action.to, targetFolioId: action.targetFolioId, customerId: action.customerId, amount: Number(action.amount), note: action.note, key: action.key })
        return (
            <Dialog title={`Move balance from ${folio.folioNo}`} onClose={onClose} onSubmit={run} footer={footer('Move it', run)}>
                {errorBox}
                <Field label='Move to'>
                    <select value={action.to} onChange={set('to')}>
                        <option value='folio'>Another folio</option>
                        <option value='company'>A company account</option>
                    </select>
                </Field>
                {action.to === 'folio' ? (
                    <Field label='Folio'>
                        <select value={action.targetFolioId} onChange={set('targetFolioId')}>
                            <option value=''>Choose a folio</option>
                            {others.map((f) => <option key={f._id} value={f._id}>{`${f.folioNo}, ${holderOf(f)}`}</option>)}
                        </select>
                    </Field>
                ) : (
                    <Field label='Company customer' hint='It becomes a posted invoice on their account, paid like any other invoice.'>
                        <select value={action.customerId} onChange={set('customerId')}>
                            <option value=''>Choose a company</option>
                            {(data.customers || []).map((c) => <option key={c._id} value={c._id}>{`${c.name} (${c.customerNo})`}</option>)}
                        </select>
                    </Field>
                )}
                <Field label='Amount' hint={`Up to ${money(folio.balance)}.`}><input type='number' min='0.01' step='0.01' value={action.amount} onChange={set('amount')} /></Field>
                <Field label='Note'><input value={action.note} maxLength={200} onChange={set('note')} /></Field>
            </Dialog>
        )
    }
    if (action.kind === 'correct') {
        const run = () => onSend('folios/correction/request', { lineId: action.line._id, reason: action.reason })
        return (
            <Dialog title='Correct a folio line' onClose={onClose} onSubmit={run} footer={footer(data.may.final ? 'Correct it' : 'Send for approval', run)}>
                {errorBox}
                <p className='ux-note'>{`${TYPE_WORDS[action.line.type]} of ${money(Math.abs(action.line.amount))} on ${action.line.postingDate}: ${action.line.description}. A reversing line is added and posted; the original stays on the folio, marked corrected.`}</p>
                <Field label='Why it is wrong'><textarea value={action.reason} maxLength={500} rows={3} onChange={set('reason')} required /></Field>
            </Dialog>
        )
    }
    if (action.kind === 'decide') {
        const run = () => onSend('folios/correction/decide', { requestId: action.request._id, approve: action.approve, note: action.note })
        return (
            <Dialog title={`${action.approve ? 'Approve' : 'Turn down'} ${action.request.requestNo}`} onClose={onClose} onSubmit={run} footer={footer(action.approve ? 'Approve' : 'Turn down', run)}>
                {errorBox}
                <p className='ux-note'>{`${action.request.folioNo}: ${TYPE_WORDS[action.request.line.type]} of ${money(Math.abs(action.request.line.amount))}. Reason given: ${action.request.reason}`}</p>
                <Field label={action.approve ? 'Note (optional)' : 'Why it is turned down'}><textarea value={action.note} maxLength={500} rows={3} onChange={set('note')} /></Field>
            </Dialog>
        )
    }
    return null
}

export default withPlace(Folios)
