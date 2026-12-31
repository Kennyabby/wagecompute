import { useEffect, useState } from 'react'
import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { Facts, History, naira, Problem, timeOf } from '../Shared/modulePage'
import LedgerEntries from '../Shared/ledgerEntries'
import { generateExcel, generatePDF } from '../../utils/exportUtils'
import BudgetForm from './BudgetForm'
import { CONTROL, REQUEST, stateOf } from './budgetWords'

const sum = (list, key) => list.reduce((n, x) => n + (Number(key ? x[key] : x) || 0), 0)
const lineName = (l) => [l.accountName, l.costLineName].filter(Boolean).join(', ') || 'All spending'
const share = (l) => { const most = l.amount + (l.extra || 0); return most > 0 ? `${Math.round(((l.actual + (l.committed || 0)) / most) * 100)}%` : '-' }

/** Amounts of one version, period by period, beside what is in force now. */
const VersionLines = ({ version, against }) => (
    <TableRoom>
        <table className='ux-table'>
            <thead><tr><th>Line</th>{version.periods.map((p) => <th key={p.from} className='is-num'>{p.name}</th>)}<th className='is-num'>Total</th>{against ? <th className='is-num'>Change</th> : null}</tr></thead>
            <tbody>{version.lines.map((l) => { const was = against?.lines.find((x) => x.key === l.key); const change = sum(l.amounts) - sum(was?.amounts || []); return <tr key={l.key}><td>{lineName(l)}</td>{l.amounts.map((a, i) => <td key={i} className='is-num'>{a ? naira(a) : '-'}</td>)}<td className='is-num'>{naira(sum(l.amounts))}</td>{against ? <td className='is-num'>{!was ? 'New line' : Math.abs(change) < 0.005 ? 'None' : `${change > 0 ? '+' : ''}${naira(change)}`}</td> : null}</tr> })}
                {(against?.lines || []).filter((l) => !version.lines.some((x) => x.key === l.key)).map((l) => <tr key={l.key}><td>{lineName(l)}</td>{version.periods.map((p) => <td key={p.from} className='is-num'>-</td>)}<td className='is-num'>-</td><td className='is-num'>{`Removed, ${naira(sum(l.amounts))}`}</td></tr>)}
            </tbody>
        </table>
    </TableRoom>
)

const ACTS = {
    request: { title: (b) => `Send ${b.name} for approval?`, label: 'Send for approval', path: 'request', why: (b) => (b.live ? 'Why it is revised' : 'Note'), must: (b) => !!b.live, text: 'The figures cannot be changed while it waits. You can withdraw it.' },
    approve: { title: (b) => `Approve ${b.name}?`, label: 'Approve', path: 'decide', body: (b) => ({ approve: true, requestedAt: b.next.requestedAt }), why: () => 'Note', text: 'Once the last approver agrees, it is in force and new spending is checked against it.' },
    reject: { title: (b) => `Turn down ${b.name}?`, label: 'Turn it down', path: 'decide', danger: true, body: (b) => ({ approve: false, requestedAt: b.next.requestedAt }), why: () => 'Why', must: () => true, text: 'It goes back to be changed and sent again.' },
    withdraw: { title: (b) => `Withdraw ${b.name}?`, label: 'Withdraw it', path: 'withdraw', text: 'It becomes a draft again.' },
    close: { title: (b) => `Close ${b.name}?`, label: 'Close the budget', path: 'status', danger: true, body: () => ({ to: 'closed' }), why: () => 'Why', must: () => true, text: 'It no longer checks spending. Its figures stay.' },
    open: { title: (b) => `Open ${b.name} again?`, label: 'Open it again', path: 'status', body: () => ({ to: 'active' }), why: () => 'Note', text: 'It checks spending again.' },
    drop: { title: (b) => (b.live ? `Drop the draft of ${b.name}?` : `Cancel ${b.name}?`), label: 'Drop the draft', path: 'status', danger: true, body: () => ({ to: 'dropped' }), why: () => 'Why', must: () => true, text: 'The draft goes. A version in force stays in force.' },
}

const BudgetPanel = ({ id, data, page, onClose, onAllowance }) => {
    const [answer, setAnswer] = useState(null)
    const [failed, setFailed] = useState('')
    const [view, setView] = useState('lines')
    const [period, setPeriod] = useState('')
    const [editing, setEditing] = useState(false)
    const [act, setAct] = useState(null) // { key, reason }
    const [problem, setProblem] = useState('')
    const [drill, setDrill] = useState(null)
    const load = async () => {
        setFailed('')
        const resp = await page.ask('open', { id })
        if (resp.ok) setAnswer(resp); else setFailed(resp.mess)
    }
    useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
    if (!answer) return <SlideOver wide title='Budget' onClose={onClose}>{failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : <Loading label='Opening the budget' rows={6} />}</SlideOver>

    const { budget: b, lines, periods, revisions, requests } = answer
    const { live, next } = b
    const may = data.may
    const inForce = live ? { ...live, lines: live.lines.map((l) => ({ ...l, accountName: lines.find((x) => x.key === l.key)?.accountName || '' })) } : null
    const state = stateOf(b)
    const figures = lines.map((l) => ({ ...l, ...(period === '' ? {} : l.periods[Number(period)]) }))
    const spending = figures.filter((l) => !l.income)
    const byPeriod = periods.map((p, i) => { const own = lines.filter((l) => !l.income).map((l) => l.periods[i]); return { ...p, amount: sum(own, 'amount'), extra: sum(own, 'extra'), actual: sum(own, 'actual'), committed: sum(own, 'committed'), left: sum(own, 'left') } })
    const run = async () => {
        const a = ACTS[act.key]
        setProblem('')
        const resp = await page.send(a.path, { id: b._id, ...(a.body?.(b) || {}), reason: act.reason, note: act.reason }, { quiet: true })
        if (!resp.ok) { setProblem(resp.mess); return }
        setAct(null)
        load()
    }
    const open = async (line) => {
        const next_ = { key: line.key, name: lineName(line), line }
        setDrill(next_)
        const resp = await page.ask('entries', { id: b._id, lineKey: line.key, ...(period === '' ? { period: -1 } : { period: Number(period) }) })
        setDrill((was) => (was?.key === line.key ? { ...next_, ...(resp.ok ? { answer: resp } : { failed: resp.mess }) } : was))
    }
    const download = async (as) => {
        const money = [{ name: 'Budgeted', reference: 'amount', numeric: true }, { name: 'Extra approved', reference: 'extra', numeric: true }, { name: 'Actual', reference: 'actual', numeric: true }, { name: 'On order', reference: 'committed', numeric: true }, { name: 'Left', reference: 'left', numeric: true }]
        const wide = lines.flatMap((l) => l.periods.map((p, i) => ({ line: lineName(l), period: periods[i].name, ...p, used: l.income ? '' : share(p) })))
        const own = lines.filter((l) => !l.income)
        const totals = { line: 'All spending', period: '', ...Object.fromEntries(['amount', 'extra', 'actual', 'committed', 'left'].map((k) => [k, sum(own, k)])), used: '' }
        const args = [[...wide, totals], [{ name: 'Line', reference: 'line' }, { name: 'Period', reference: 'period' }, ...money, { name: 'Used', reference: 'used' }], page.companyInfo, { startDate: live.from, endDate: live.to }, `Budget ${b.budgetNo} ${b.name}`, { Version: String(live.version), Approved: `${timeOf(live.approvedAt)}, ${page.who(live.approvedBy)}` }]
        const done = await (as === 'pdf' ? generatePDF(...args, { totalsRow: true }) : generateExcel(...args, false, { skipAutoTotals: true }))
        if (done !== false) page.say('Budget downloaded.')
    }
    const button = (key, label, variant) => <Button key={key} variant={variant} disabled={!!page.busy} onClick={() => { setProblem(''); setAct({ key, reason: '' }) }}>{label}</Button>
    const settled = ['closed', 'cancelled'].includes(b.status)
    const drafted = next && ['draft', 'rejected'].includes(next.status)
    const a = act ? ACTS[act.key] : null

    if (editing) return <BudgetForm budget={b} version={next || live} data={data} page={page} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load() }} />
    return (
        <>
            <SlideOver
                wide title={`${b.name} (${b.budgetNo})`} subtitle={live ? `${live.from} to ${live.to}, version ${live.version}` : `${next?.from || ''} to ${next?.to || ''}, never approved`} onClose={onClose}
                footer={<>
                    <span className='ux-push mp-buttons'>{live ? <><Button onClick={() => download('pdf')}><IoDownloadOutline /> PDF</Button><Button onClick={() => download('excel')}><IoDownloadOutline /> Excel</Button></> : null}</span>
                    {may.manage && drafted && !settled ? button('drop', live ? 'Drop the draft' : 'Cancel it', 'danger') : null}
                    {may.manage && b.status === 'active' && next?.status !== 'requested' ? button('close', 'Close') : null}
                    {may.manage && b.status === 'closed' ? button('open', 'Open it again', 'primary') : null}
                    {next?.status === 'requested' && (b.mine || may.manage) ? button('withdraw', 'Withdraw') : null}
                    {may.manage && !settled && next?.status !== 'requested' ? <Button onClick={() => setEditing(true)}>{next ? 'Change the draft' : 'Revise'}</Button> : null}
                    {may.manage && drafted && !settled ? button('request', 'Send for approval', 'primary') : null}
                    {b.canDecide ? <>{button('reject', 'Turn down', 'danger')}{button('approve', 'Approve', 'primary')}</> : null}
                </>}
            >
                {next?.status === 'requested' ? <div className='mp-problem'><Notice tone='warn' title={`Version ${next.version} is waiting for approval`}>{`Sent by ${page.who(next.requestedBy)}, ${timeOf(next.requestedAt)}.${next.reason ? ` ${next.reason}` : ''}${next.approvals?.length ? ` Approved so far by ${next.approvals.map((x) => page.who(x.by)).join(', ')}.` : ''}`}</Notice></div> : null}
                {next?.status === 'rejected' ? <div className='mp-problem'><Notice tone='bad' title='Turned down'>{next.decisionNote}</Notice></div> : null}
                <Facts rows={[['State', <Tag tone={state[1]}>{state[0]}</Tag>], ['When spending goes over', CONTROL[(live || next)?.control]], ['Written', `${timeOf(b.createdAt)}, ${page.who(b.createdBy)}`], ['Sent for approval', live?.requestedAt ? `${timeOf(live.requestedAt)}, ${page.who(live.requestedBy)}` : ''], ['Approved', live ? `${timeOf(live.approvedAt)}, ${page.who(live.approvedBy)}` : ''], ['Notes', (live || next)?.notes]]} />

                {next ? (
                    <section className='mp-section'>
                        <h3 className='ux-section'>{live ? `Version ${next.version}, ${next.status === 'requested' ? 'waiting for approval' : 'a draft'}` : 'The amounts'}</h3>
                        <VersionLines version={next} against={inForce} />
                    </section>
                ) : null}

                {live ? (
                    <section className='mp-section'>
                        <h3 className='ux-section'>{`In force, version ${live.version}`}</h3>
                        <Tabs label='View' value={view} onChange={setView} items={[{ key: 'lines', label: 'By line' }, { key: 'periods', label: 'By period' }, { key: 'versions', label: `Versions (${revisions.length})` }, { key: 'requests', label: `Requests to go over (${requests.length})` }]} />
                        {view === 'lines' ? (
                            <>
                                <div className='ux-toolbar'><Field label='Period'><select value={period} onChange={(e) => setPeriod(e.target.value)}><option value=''>Whole budget</option>{periods.map((p, i) => <option key={p.from} value={i}>{p.name}</option>)}</select></Field></div>
                                <div className='ux-stats'>
                                    <Stat label='Budgeted' value={naira(sum(spending, 'amount') + sum(spending, 'extra'))} note={sum(spending, 'extra') ? `${naira(sum(spending, 'extra'))} of it approved later` : 'Spending lines'} />
                                    <Stat label='Actual' value={naira(sum(spending, 'actual'))} />
                                    <Stat label='On order or in stock' value={naira(sum(spending, 'committed'))} />
                                    <Stat label='Left' value={naira(sum(spending, 'left'))} tone={sum(spending, 'left') < 0 ? 'bad' : ''} />
                                </div>
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Line</th><th className='is-num'>Budgeted</th><th className='is-num'>Extra approved</th><th className='is-num'>Actual</th><th className='is-num'>On order</th><th className='is-num'>Left</th><th className='is-num'>Used</th></tr></thead>
                                        <tbody>{figures.map((l) => (
                                            <tr key={l.key}>
                                                <td>{page.link('cost-lines', { line: l.costLineId }, l.costLineName) !== '-' ? <>{l.accountName ? `${l.accountName}, ` : ''}{page.link('cost-lines', { line: l.costLineId }, l.costLineName)}</> : lineName(l)}{l.income ? <span className='mp-sub'>Income. Left is how far it is past the target.</span> : null}</td>
                                                <td className='is-num'>{naira(l.amount)}</td><td className='is-num'>{l.extra ? naira(l.extra) : '-'}</td>
                                                <td className='is-num'><button type='button' className='ux-row-button mp-inline' title='See the entries' onClick={() => open(l)}>{naira(l.actual)}</button></td>
                                                <td className='is-num'>{l.committed ? naira(l.committed) : '-'}</td>
                                                <td className='is-num'>{!l.income && l.left < -0.005 ? <Tag tone='bad'>{naira(l.left)}</Tag> : naira(l.left)}</td><td className='is-num'>{share(l)}</td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            </>
                        ) : null}
                        {view === 'periods' ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Period</th><th>Dates</th><th className='is-num'>Budgeted</th><th className='is-num'>Extra approved</th><th className='is-num'>Actual</th><th className='is-num'>On order</th><th className='is-num'>Left</th><th className='is-num'>Used</th></tr></thead>
                                    <tbody>{byPeriod.map((p, i) => <tr key={p.from}><td><button type='button' className='ux-row-button mp-inline' onClick={() => { setPeriod(String(i)); setView('lines') }}>{p.name}</button></td><td>{`${p.from} to ${p.to}`}</td><td className='is-num'>{naira(p.amount)}</td><td className='is-num'>{p.extra ? naira(p.extra) : '-'}</td><td className='is-num'>{naira(p.actual)}</td><td className='is-num'>{p.committed ? naira(p.committed) : '-'}</td><td className='is-num'>{p.left < -0.005 ? <Tag tone='bad'>{naira(p.left)}</Tag> : naira(p.left)}</td><td className='is-num'>{share(p)}</td></tr>)}</tbody>
                                </table>
                            </TableRoom>
                        ) : null}
                        {view === 'versions' ? revisions.map((r) => (
                            <details key={r._id} className='mp-stop'>
                                <summary>{`Version ${r.version}, ${naira(r.total)}, approved ${timeOf(r.approvedAt)} by ${page.who(r.approvedBy)}`}{r.reason ? <span className='mp-sub'>{r.reason}</span> : null}</summary>
                                <VersionLines version={r} against={revisions.find((x) => x.version === r.version - 1)} />
                            </details>
                        )) : null}
                        {view === 'requests' ? (requests.length ? (
                            <Paged rows={requests} label='requests'>{(shown) => (
                                <table className='ux-table'>
                                    <thead><tr><th>Number</th><th>Line</th><th>Period</th><th className='is-num'>More asked</th><th>Asked by</th><th>State</th></tr></thead>
                                    <tbody>{shown.map((r) => <tr key={r._id}><td><button type='button' className='ux-row-button mp-inline' onClick={() => onAllowance(r._id)}>{r.requestNo}</button></td><td>{r.lineName}</td><td>{r.periodName}</td><td className='is-num'>{naira(r.amount)}</td><td>{page.who(r.requestedBy)}<span className='mp-sub'>{timeOf(r.requestedAt)}</span></td><td><Tag tone={REQUEST[r.status]?.[1]}>{REQUEST[r.status]?.[0]}</Tag></td></tr>)}</tbody>
                                </table>
                            )}</Paged>
                        ) : <Empty title='Nobody has asked to go over this budget' />) : null}
                    </section>
                ) : null}
                <History steps={b.history} who={page.who} />
            </SlideOver>
            {drill ? (
                <LedgerEntries
                    title={drill.name} subtitle={drill.answer ? `${drill.answer.period.name}, ${drill.answer.period.from} to ${drill.answer.period.to}` : ''} answer={drill.answer} failed={drill.failed} onRetry={() => open(drill.line)} columns={[['Amount', 'amount']]} page={page} onClose={() => setDrill(null)}
                    extra={drill.answer ? (
                        <>
                            {drill.answer.payroll ? <p>{`Pay from the approved months: ${naira(drill.answer.payroll)}`}</p> : null}
                            {drill.answer.orders.length ? <section className='mp-section'><h3 className='ux-section'>Open purchase orders</h3><ul className='mp-history'>{drill.answer.orders.map((o, i) => <li key={i}>{page.link('purchase', { purchase: String(o.ref || '') }, o.documentNo || 'Purchase order')}{`, ${o.day}, ${naira(o.amount)}`}</li>)}</ul></section> : null}
                        </>
                    ) : null}
                />
            ) : null}
            {act ? (
                <Dialog title={a.title(b)} onClose={() => setAct(null)} onSubmit={run} footer={<><Button onClick={() => setAct(null)}>Go back</Button><Button type='submit' variant={a.danger ? 'danger' : 'primary'} disabled={!!page.busy || (a.must?.(b) && !act.reason.trim())}>{a.label}</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{a.text}</p>
                    {a.why ? <Field label={a.why(b)} hint={a.must?.(b) ? undefined : 'Optional.'}><textarea rows={3} maxLength={300} value={act.reason} onChange={(e) => setAct({ ...act, reason: e.target.value })} /></Field> : null}
                </Dialog>
            ) : null}
        </>
    )
}

export default BudgetPanel
