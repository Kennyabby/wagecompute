import { useEffect, useState } from 'react'
import { IoAdd, IoArrowBack, IoRefresh } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Paged, SearchBox, SectionHead, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, has, History, naira, Problem, timeOf, useModulePage } from '../Shared/modulePage'
import BudgetForm from './BudgetForm'
import BudgetPanel from './BudgetPanel'
import { REQUEST, stateOf } from './budgetWords'

/**
 * Budgets: amounts for accounts and cost lines, period by period, with every
 * approved version kept, and requests to spend past one that blocks. The
 * server checks the approvals and works out every figure
 * (wageserver Budgets/budgets.js).
 */
const Budgets = () => {
    const page = useModulePage('budgets', 'Budgets')
    const { data, failed, load, send, who } = page
    const { asked, from, back } = useAskedFor('budget')
    const { asked: askedRequest } = useAskedFor('request')
    const [tab, setTab] = useKept('tab', 'budgets')
    const [words, setWords] = useKept('words', '')
    const [state, setState] = useKept('state', '')
    const [openId, setOpenId] = useKept('open', '')
    const [requestId, setRequestId] = useKept('request', '')
    const [writing, setWriting] = useState(false)
    const [act, setAct] = useState(null) // { approve: bool | 'withdraw', note }
    const [problem, setProblem] = useState('')
    const may = data?.may || {}
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => {
        if (!data) return
        const b = asked && data.budgets.find((x) => [x._id, x.budgetNo].includes(asked))
        if (b) { setTab('budgets'); setOpenId(b._id) }
        const r = askedRequest && data.requests.find((x) => [x._id, x.requestNo].includes(askedRequest))
        if (r) { setTab('requests'); setRequestId(r._id) }
    }, [asked, askedRequest, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */
    const budgets = (data?.budgets || []).filter((b) => (!state || (state === 'waiting' ? b.nextStatus === 'requested' : state === 'over' ? b.over : b.status === state)) && has(b, words, ['name', 'budgetNo']))
    const requests = (data?.requests || []).filter((r) => (!state || state !== 'waiting' || r.status === 'requested') && has(r, words, ['requestNo', 'budgetName', 'budgetNo', 'lineName', 'reason', 'requestedBy', 'forWhat']))
    const request = data?.requests.find((r) => r._id === requestId)
    const waiting = (data?.requests || []).filter((r) => r.status === 'requested').length
    const decide = async () => {
        setProblem('')
        const resp = await send(act.approve === 'withdraw' ? 'allowances/withdraw' : 'allowances/decide', { id: request._id, approve: act.approve === true, note: act.note }, { quiet: true })
        if (resp.ok) setAct(null); else setProblem(resp.mess)
    }

    return (
        <main className='ux mp'>
            <SectionHead
                title='Budgets'
                description='What may be spent on each account and cost line, against what was spent and what is on order.'
                actions={<>
                    {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {may.manage ? <Button variant='primary' onClick={() => setWriting(true)}><IoAdd /> New budget</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading budgets' rows={5} /></Card> : null}
            {data ? (
                <>
                    <Tabs label='What to show' value={tab} onChange={(t) => { setState(''); setTab(t) }} items={[{ key: 'budgets', label: 'Budgets' }, { key: 'requests', label: `Requests to go over${waiting ? ` (${waiting} waiting)` : ''}` }]} />
                    <div className='ux-toolbar'>
                        <SearchBox label={tab === 'budgets' ? 'Search by name or number' : 'Search by number, budget, line or person'} value={words} onChange={(e) => setWords(e.target.value)} />
                        <Field label='Show'><select value={state} onChange={(e) => setState(e.target.value)}><option value=''>All</option><option value='waiting'>Waiting for approval</option>{tab === 'budgets' ? <><option value='active'>In force</option><option value='over'>Over budget</option><option value='draft'>Drafts</option><option value='closed'>Closed</option><option value='cancelled'>Cancelled</option></> : null}</select></Field>
                    </div>
                    {tab === 'budgets' ? (
                        <Card flush title='Budgets' description='Amounts are for spending lines. Income lines show inside each budget.'>
                            {budgets.length ? (
                                <Paged rows={budgets} label='budgets' keepAs='budgets' resetKey={`${words}${state}`}>{(shown) => (
                                    <table className='ux-table'>
                                        <thead><tr><th>Budget</th><th>Dates</th><th className='is-num'>Budgeted</th><th className='is-num'>Actual</th><th className='is-num'>On order</th><th className='is-num'>Left</th><th>Approved</th><th>State</th></tr></thead>
                                        <tbody>{shown.map((b) => { const s = stateOf(b); return (
                                            <tr key={b._id} className={[b._id, b.budgetNo].includes(asked) ? 'mp-asked' : ''}>
                                                <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpenId(b._id)}>{`${b.name} (${b.budgetNo})`}</button></td>
                                                <td>{`${b.from} to ${b.to}`}</td>
                                                <td className='is-num'>{naira(b.amount + (b.extra || 0))}</td><td className='is-num'>{b.actual === undefined ? '-' : naira(b.actual)}</td><td className='is-num'>{b.committed === undefined ? '-' : naira(b.committed)}</td><td className='is-num'>{b.left === undefined ? '-' : naira(b.left)}</td>
                                                <td>{b.approvedAt ? timeOf(b.approvedAt) : 'Not yet'}</td>
                                                <td><Tag tone={s[1]}>{s[0]}</Tag>{b.over ? <> <Tag tone='bad'>A line is over</Tag></> : null}</td>
                                            </tr>
                                        ) })}</tbody>
                                    </table>
                                )}</Paged>
                            ) : <Empty title={words || state ? 'Nothing matches' : 'No budgets yet'}>{words || state ? 'Try another word or choose All.' : may.manage ? 'Write the first one. It counts once it is approved.' : 'None has been written.'}</Empty>}
                        </Card>
                    ) : (
                        <Card flush title='Requests to go over' description='Someone met a budget that stops spending and asked for more.'>
                            {requests.length ? (
                                <Paged rows={requests} label='requests' keepAs='requests' resetKey={`${words}${state}`}>{(shown) => (
                                    <table className='ux-table'>
                                        <thead><tr><th>Request</th><th>Budget</th><th>Line</th><th>Period</th><th className='is-num'>More asked</th><th>Asked</th><th>Decided</th><th>State</th></tr></thead>
                                        <tbody>{shown.map((r) => <tr key={r._id}><td><button type='button' className='ux-row-button mp-inline' onClick={() => setRequestId(r._id)}>{r.requestNo}</button></td><td><button type='button' className='ux-row-button mp-inline' onClick={() => { setTab('budgets'); setOpenId(r.budgetId) }}>{`${r.budgetName} (${r.budgetNo})`}</button></td><td>{r.lineName}</td><td>{r.periodName}</td><td className='is-num'>{naira(r.amount)}</td><td>{timeOf(r.requestedAt)}<span className='mp-sub'>{who(r.requestedBy)}</span></td><td>{r.decidedAt ? timeOf(r.decidedAt) : '-'}</td><td><Tag tone={REQUEST[r.status]?.[1]}>{REQUEST[r.status]?.[0]}</Tag></td></tr>)}</tbody>
                                    </table>
                                )}</Paged>
                            ) : <Empty title={words || state ? 'Nothing matches' : 'No requests'}>{words || state ? 'Try another word or choose All.' : 'They show here when a budget set to stop spending is reached.'}</Empty>}
                        </Card>
                    )}
                </>
            ) : null}

            {writing ? <BudgetForm data={data} page={page} onClose={() => setWriting(false)} onDone={(resp) => { setWriting(false); setTab('budgets'); setOpenId(resp.id) }} /> : null}
            {data && openId && !writing && data.budgets.some((b) => b._id === openId) ? <BudgetPanel key={openId} id={openId} data={data} page={page} onClose={() => setOpenId('')} onAllowance={(id) => setRequestId(id)} /> : null}
            {request ? (
                <SlideOver
                    title={request.requestNo} subtitle={`${request.budgetName} (${request.budgetNo})`} onClose={() => setRequestId('')}
                    footer={request.status === 'requested' ? <>
                        {request.mine ? <Button onClick={() => { setProblem(''); setAct({ approve: 'withdraw', note: '' }) }}>Withdraw</Button> : null}
                        {request.canDecide ? <><Button variant='danger' onClick={() => { setProblem(''); setAct({ approve: false, note: '' }) }}>Turn down</Button><Button variant='primary' onClick={() => { setProblem(''); setAct({ approve: true, note: '' }) }}>Approve</Button></> : null}
                    </> : null}
                >
                    <Facts rows={[['State', <Tag tone={REQUEST[request.status]?.[1]}>{REQUEST[request.status]?.[0]}</Tag>], ['More asked', naira(request.amount)], ['Line', request.lineName], ['Period', request.periodName], ['For', request.forWhat], ['Why', request.reason], ['Asked', `${timeOf(request.requestedAt)}, ${who(request.requestedBy)}`], ['Approved so far', request.approvals?.length ? request.approvals.map((x) => who(x.by)).join(', ') : ''], ['Decided', request.decidedAt ? `${timeOf(request.decidedAt)}, ${who(request.decidedBy)}` : ''], ['Note', request.decisionNote]]} />
                    <History steps={request.history} who={who} />
                </SlideOver>
            ) : null}
            {request && act ? (
                <Dialog title={act.approve === 'withdraw' ? `Withdraw ${request.requestNo}?` : act.approve ? `Approve ${request.requestNo}?` : `Turn down ${request.requestNo}?`} onClose={() => setAct(null)} onSubmit={decide} footer={<><Button onClick={() => setAct(null)}>Go back</Button><Button type='submit' variant={act.approve === true ? 'primary' : 'danger'} disabled={!!page.busy || (act.approve === false && !act.note.trim())}>{act.approve === 'withdraw' ? 'Withdraw it' : act.approve ? 'Approve' : 'Turn it down'}</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{act.approve === 'withdraw' ? 'Nothing more may be spent because of it.' : act.approve ? `${naira(request.amount)} more may be spent on ${request.lineName} in ${request.periodName}.` : 'The budget stays as it is.'}</p>
                    {act.approve === 'withdraw' ? null : <Field label={act.approve ? 'Note' : 'Why'} hint={act.approve ? 'Optional.' : undefined}><textarea rows={3} maxLength={500} value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} /></Field>}
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(Budgets)
