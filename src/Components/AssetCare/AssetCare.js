import { useEffect, useState } from 'react'
import { IoAdd, IoArrowBack, IoRefresh } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Paged, SearchBox, SectionHead, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { has, naira, Problem, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { useCostLines } from '../Shared/costLines'
import AssetSide from './AssetSide'
import JobPanel from './JobPanel'
import { HandoverForm, JobForm, PlanForm, ReadingForm, ReturnForm } from './CareForms'
import { DUE, dueWords, everyWords, JOB, KIND, METER, titled } from './careWords'

/**
 * Asset custody and maintenance: who or where each asset is with, proof of
 * every handover, meter readings, service plans and work orders. The server
 * checks every right and works out what is due
 * (wageserver AssetCare/assetCare.js).
 */
const AssetCare = () => {
    const page = useModulePage('assetCare', 'Asset custody and maintenance')
    const { data, failed, load, send, who } = page
    const costs = useCostLines()
    const { asked: askedAsset, from, back } = useAskedFor('asset')
    const { asked: askedJob } = useAskedFor('job')
    const [tab, setTab] = useKept('tab', 'assets')
    const [words, setWords] = useKept('words', '')
    const [show, setShow] = useKept('show', '')
    const [assetId, setAssetId] = useKept('asset', '')
    const [jobId, setJobId] = useKept('job', '')
    const [form, setForm] = useState(null) // { kind, asset?, custody?, plan?, job? }
    const [voiding, setVoiding] = useState(null)
    const [problem, setProblem] = useState('')
    const may = data?.may || {}
    const either = may.assign || may.maintain
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => {
        if (!data) return
        const a = askedAsset && data.assets.find((x) => [x._id, x.assetNo].includes(askedAsset))
        if (a) { setTab('assets'); setAssetId(a._id) }
        const j = askedJob && data.jobs.find((x) => [x._id, x.jobNo].includes(askedJob))
        if (j) { setTab('jobs'); setJobId(j._id) }
    }, [askedAsset, askedJob, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */
    const heldBy = (id) => data.custody.find((c) => c.live && c.assetId === id)
    const asset = data?.assets.find((a) => a._id === assetId)
    const job = data?.jobs.find((j) => j._id === jobId)
    const due = (data?.plans || []).filter((p) => ['overdue', 'soon'].includes(p.due.status))
    const openJobs = (data?.jobs || []).filter((j) => j.live)
    const goTo = (t) => { setShow(''); setTab(t) }
    const assetButton = (row) => <button type='button' className='ux-row-button mp-inline' onClick={() => setAssetId(row.assetId || row._id)}>{row.assetId ? titled(row) : `${row.name} (${row.assetNo})`}</button>
    const jobButton = (no) => { const j = data.jobs.find((x) => x.jobNo === no); return j ? <button type='button' className='ux-row-button mp-inline' onClick={() => setJobId(j._id)}>{no}</button> : no || '-' }

    const SHOW = {
        assets: [['', 'In use'], ['held', 'With someone or somewhere'], ['free', 'Not handed out'], ['all', 'Every asset, also sold and disposed']],
        custody: [['', 'Every handover'], ['live', 'Not returned']],
        plans: [['', 'Every plan'], ['overdue', 'Overdue'], ['soon', 'Due soon'], ['stopped', 'Stopped']],
        jobs: [['', 'Every work order'], ['open', 'Not finished'], ['done', 'Finished'], ['cancelled', 'Cancelled']],
        readings: [['', 'Every reading'], ['km', 'Kilometres'], ['hours', 'Hours']],
    }
    const rows = !data ? [] : {
        assets: () => data.assets.filter((a) => (show === 'all' || a.inUse) && (show !== 'held' || heldBy(a._id)) && (show !== 'free' || !heldBy(a._id)) && has({ ...a, held: heldBy(a._id)?.holder.name }, words, ['name', 'assetNo', 'serialNo', 'location', 'groupName', 'custodianName', 'held'])),
        custody: () => data.custody.filter((c) => (!show || c.live) && has({ ...c, holderName: c.holder.name }, words, ['assetName', 'assetNo', 'holderName', 'receivedBy', 'note'])),
        plans: () => data.plans.filter((p) => (!show || p.due.status === show) && has(p, words, ['name', 'assetName', 'assetNo'])).sort((a, b) => DUE[a.due.status][2] - DUE[b.due.status][2]),
        jobs: () => data.jobs.filter((j) => (!show || (show === 'open' ? j.live : j.status === show)) && has(j, words, ['jobNo', 'title', 'assetName', 'assetNo', 'assignedName', 'notes'])),
        readings: () => data.readings.filter((r) => (!show || r.meter === show) && has(r, words, ['assetName', 'assetNo', 'note'])),
    }[tab]()

    const heads = {
        assets: ['Asset', 'Group', 'With', 'Since', 'Meters', 'Next service', ['Spent on it']],
        custody: ['Asset', 'With', 'Handed over', 'Received by', 'Condition', 'Returned', 'Condition on return'],
        plans: ['Plan', 'Asset', 'How often', 'Last done', 'Due', 'Work order', 'State'],
        jobs: ['Work order', 'Asset', 'What', 'Opened', 'Due', 'Finished', 'Who does it', ['Cost'], ...(page.expected.show ? [[EXPECTED_LABEL]] : []), 'State'],
        readings: ['Asset', 'Date', 'Meter', ['Reading'], ['Done in all'], 'Recorded by', 'Note', ''],
    }
    const cells = {
        assets: (a) => {
            const c = heldBy(a._id)
            const plan = data.plans.filter((p) => p.assetId === a._id && p.due.status !== 'stopped').sort((x, y) => DUE[x.due.status][2] - DUE[y.due.status][2])[0]
            return [assetButton(a), a.groupName || '-', c ? c.holder.name : a.custodianName || a.location || '-', c?.day || '-', Object.entries(a.meters).filter(([, m]) => m).map(([k, m]) => `${qty(m.value)} ${METER[k]}`).join(', ') || '-', plan ? <span>{dueWords(plan)} {plan.due.status !== 'ok' ? <Tag tone={DUE[plan.due.status][1]}>{DUE[plan.due.status][0]}</Tag> : null}</span> : '-', [a.spent ? naira(a.spent) : '-']]
        },
        custody: (c) => [assetButton(c), c.holder.name, <span>{c.day}<span className='mp-sub'>{who(c.createdBy)}</span></span>, c.receivedBy, c.condition, c.live ? (may.assign ? <Button small onClick={() => setForm({ kind: 'return', custody: c })}>Take it back</Button> : 'Not yet') : <span>{c.returned?.day || '-'}<span className='mp-sub'>{c.returned?.to ? `to ${c.returned.to}` : ''}</span></span>, c.returned?.condition || '-'],
        plans: (p) => [may.maintain ? <button type='button' className='ux-row-button mp-inline' onClick={() => setForm({ kind: 'plan', plan: p })}>{p.name}</button> : p.name, assetButton(p), everyWords(p), `${p.lastDay}${p.meter ? `, at ${qty(p.lastTotal)} ${METER[p.meter]}` : ''}`, dueWords(p), p.openJob ? jobButton(p.openJob) : may.maintain && p.due.status !== 'stopped' ? <Button small onClick={() => setForm({ kind: 'job', plan: p })}>Open one</Button> : '-', <Tag tone={DUE[p.due.status][1]}>{DUE[p.due.status][0]}</Tag>],
        jobs: (j) => [jobButton(j.jobNo), assetButton(j), <span>{j.title}<span className='mp-sub'>{KIND[j.kind]}</span></span>, timeOf(j.createdAt), <span>{j.dueDay || '-'}{j.live && j.dueDay && j.dueDay < data.today ? <> <Tag tone='bad'>Late</Tag></> : null}</span>, j.doneDay && j.status === 'done' ? j.doneDay : '-', j.assignedName || '-', [j.cost.total ? naira(j.cost.total) : '-'], ...(page.expected.show ? [[naira(page.expected.ref(j.jobNo))]] : []), <Tag tone={JOB[j.status]?.[1]}>{JOB[j.status]?.[0]}</Tag>],
        readings: (r) => [assetButton(r), r.day, METER[r.meter], [qty(r.value)], [r.voided ? '-' : r.total === null ? '-' : qty(r.total)], <span>{who(r.createdBy)}<span className='mp-sub'>{timeOf(r.createdAt)}</span></span>, r.voided ? `Void: ${r.voidReason}` : [r.replaced ? `Meter replaced, the old one ended at ${qty(r.oldValue)}` : '', r.note].filter(Boolean).join('. ') || '-', either && !r.voided ? <Button small variant='quiet' onClick={() => { setProblem(''); setVoiding({ reading: r, reason: '' }) }}>It is wrong</Button> : ''],
    }
    const NAMES = { assets: 'Assets', custody: 'Handovers', plans: 'Service plans', jobs: 'Work orders', readings: 'Meter readings' }
    const NOTHING = { assets: 'Assets show here once they are posted in Assets.', custody: 'Hand an asset to a person, a place or a vehicle and it shows here.', plans: 'Add a plan to be told when an asset needs its next service.', jobs: 'Open one for a repair, or from a plan that is due.', readings: 'Record what a meter reads to plan services by distance or hours.' }

    return (
        <main className='ux mp'>
            <SectionHead
                title='Asset custody and maintenance'
                description='Who has each asset and in what condition, what its meter reads, and when its next service is due.'
                actions={<>
                    {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {either && tab === 'readings' ? <Button variant='primary' onClick={() => setForm({ kind: 'reading' })}><IoAdd /> Record a reading</Button> : null}
                    {may.assign && ['assets', 'custody'].includes(tab) ? <Button variant='primary' onClick={() => setForm({ kind: 'handover' })}><IoAdd /> Hand over an asset</Button> : null}
                    {may.maintain && tab === 'plans' ? <Button variant='primary' onClick={() => setForm({ kind: 'plan' })}><IoAdd /> New plan</Button> : null}
                    {may.maintain && tab === 'jobs' ? <Button variant='primary' onClick={() => setForm({ kind: 'job' })}><IoAdd /> New work order</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading assets' rows={5} /></Card> : null}
            {data ? (
                <>
                    <Tabs label='What to show' value={tab} onChange={goTo} items={[{ key: 'assets', label: 'Assets' }, { key: 'custody', label: 'Handovers' }, { key: 'plans', label: `Service plans${due.length ? ` (${due.length} due)` : ''}` }, { key: 'jobs', label: `Work orders${openJobs.length ? ` (${openJobs.length} open)` : ''}` }, { key: 'readings', label: 'Meter readings' }]} />
                    <div className='ux-toolbar'>
                        <SearchBox label='Search' value={words} onChange={(e) => setWords(e.target.value)} />
                        <Field label='Show'><select value={show} onChange={(e) => setShow(e.target.value)}>{SHOW[tab].map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
                    </div>
                    <Card flush title={NAMES[tab]}>
                        {rows.length ? (
                            <Paged key={tab} rows={rows} label={NAMES[tab].toLowerCase()} keepAs={tab} resetKey={`${words}${show}`}>{(shown) => (
                                <table className='ux-table'>
                                    <thead><tr>{heads[tab].map((h, i) => (Array.isArray(h) ? <th key={i} className='is-num'>{h[0]}</th> : <th key={i} aria-label={h ? undefined : 'Correct it'}>{h}</th>))}</tr></thead>
                                    <tbody>{shown.map((r) => <tr key={r._id} className={r.voided ? 'mp-void' : ''}>{cells[tab](r).map((c, i) => (Array.isArray(c) ? <td key={i} className='is-num'>{c[0]}</td> : <td key={i}>{c}</td>))}</tr>)}</tbody>
                                </table>
                            )}</Paged>
                        ) : <Empty title={words || show ? 'Nothing matches' : `No ${NAMES[tab].toLowerCase()} yet`}>{words || show ? 'Try another word or choice.' : NOTHING[tab]}</Empty>}
                    </Card>
                </>
            ) : null}

            {asset && !form ? <AssetSide asset={asset} held={heldBy(asset._id)} data={data} page={page} costs={costs} onForm={setForm} onJob={(id) => setJobId(id)} onClose={() => setAssetId('')} /> : null}
            {job && !form ? <JobPanel key={job._id} job={job} data={data} page={page} costs={costs} onEdit={() => setForm({ kind: 'job', job })} onAsset={() => { setJobId(''); setAssetId(job.assetId) }} onClose={() => setJobId('')} /> : null}
            {form?.kind === 'handover' ? <HandoverForm asset={form.asset} data={data} page={page} onClose={() => setForm(null)} /> : null}
            {form?.kind === 'return' ? <ReturnForm custody={form.custody} data={data} page={page} onClose={() => setForm(null)} /> : null}
            {form?.kind === 'reading' ? <ReadingForm asset={form.asset} data={data} page={page} onClose={() => setForm(null)} /> : null}
            {form?.kind === 'plan' ? <PlanForm plan={form.plan} asset={form.asset} data={data} page={page} onClose={() => setForm(null)} /> : null}
            {form?.kind === 'job' ? <JobForm job={form.job} plan={form.plan} asset={form.asset} data={data} page={page} costs={costs} onClose={() => setForm(null)} onDone={(id) => { setForm(null); setJobId(id) }} /> : null}
            {voiding ? (
                <Dialog title='Take this reading out?' onClose={() => setVoiding(null)} onSubmit={async () => { const resp = await send('readings/void', { id: voiding.reading._id, reason: voiding.reason }, { quiet: true }); if (resp.ok) setVoiding(null); else setProblem(resp.mess) }} footer={<><Button onClick={() => setVoiding(null)}>Keep it</Button><Button type='submit' variant='danger' disabled={!!page.busy || !voiding.reason.trim()}>Take it out</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{`${titled(voiding.reading)}, ${qty(voiding.reading.value)} ${METER[voiding.reading.meter]} on ${voiding.reading.day}. It stays in the list, marked void, and no longer counts.`}</p>
                    <Field label='What is wrong with it'><textarea rows={3} maxLength={300} value={voiding.reason} onChange={(e) => setVoiding({ ...voiding, reason: e.target.value })} /></Field>
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(AssetCare)
