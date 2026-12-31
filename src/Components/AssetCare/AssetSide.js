import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, Empty, LoadFailed, Loading, SlideOver, Tag } from '../Shared/ui/kit'
import { Facts, naira, qty, timeOf } from '../Shared/modulePage'
import { DUE, dueWords, everyWords, JOB, METER } from './careWords'

/** The signatures and photos of one handover, loaded when asked for. */
const Proof = ({ row, page, onClose }) => {
    const { fileSrc } = useContext(ContextProvider)
    const [proof, setProof] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => { setFailed(''); const resp = await page.ask('custody/proof', { id: row._id }); if (resp.ok) setProof(resp); else setFailed(resp.mess) }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const part = (title, p) => (p?.signature || p?.photoId ? (
        <section className='mp-section'>
            <h3 className='ux-section'>{title}</h3>
            {p.signature ? <img className='mp-proof' src={p.signature} alt={`Signature, ${title.toLowerCase()}`} /> : null}
            {p.photoId ? <a href={fileSrc?.(p.photoId)} target='_blank' rel='noopener noreferrer'><img className='mp-proof' src={fileSrc?.(p.photoId)} alt={`The asset, ${title.toLowerCase()}`} /></a> : null}
        </section>
    ) : null)
    return (
        <Dialog wide title={`Proof, ${row.holder.name}`} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !proof ? <Loading label='Loading the proof' rows={3} /> : (
                <>{part('Handed over', proof)}{part('Returned', proof.returned)}{!proof.signature && !proof.photoId && !proof.returned?.signature && !proof.returned?.photoId ? <Empty title='No signature or photo'>None was taken.</Empty> : null}</>
            )}
        </Dialog>
    )
}

const AssetSide = ({ asset, held, data, page, costs, onForm, onJob, onClose }) => {
    const [proof, setProof] = useState(null)
    const { may } = data
    const mine = (list) => list.filter((x) => x.assetId === asset._id)
    const history = mine(data.custody)
    const plans = mine(data.plans)
    const jobs = mine(data.jobs)
    const holder = held?.holder
    const holderLink = !holder ? 'Not handed out' : holder.kind === 'person' ? page.link('employees', { person: holder.id }, `${holder.name} (${holder.id})`) : holder.name
    return (
        <>
            <SlideOver
                wide title={`${asset.name} (${asset.assetNo})`} subtitle={[asset.groupName, asset.inUse ? '' : 'No longer in use'].filter(Boolean).join(', ')} onClose={onClose}
                footer={asset.inUse ? <>
                    {may.assign || may.maintain ? <Button className='ux-push' onClick={() => onForm({ kind: 'reading', asset })}>Record a reading</Button> : null}
                    {may.maintain ? <><Button onClick={() => onForm({ kind: 'plan', asset })}>New plan</Button><Button onClick={() => onForm({ kind: 'job', asset })}>New work order</Button></> : null}
                    {may.assign && held ? <Button onClick={() => onForm({ kind: 'return', custody: held })}>Take it back</Button> : null}
                    {may.assign ? <Button variant='primary' onClick={() => onForm({ kind: 'handover', asset })}>{held ? 'Pass it on' : 'Hand it over'}</Button> : null}
                </> : null}
            >
                <Facts rows={[
                    ['Record', page.link('assets', { asset: asset._id }, asset.assetNo)], ['With', holderLink], ['Since', held?.day], ['Condition', held?.condition || history[0]?.returned?.condition], ['Place', asset.location], ['Serial number', asset.serialNo],
                    ...Object.entries(asset.meters).filter(([, m]) => m).map(([k, m]) => [k === 'km' ? 'Distance' : 'Hours run', `${qty(m.value)} ${METER[k]} on ${m.day}${m.total !== m.value ? `, ${qty(m.total)} in all` : ''}`]),
                    ['Spent on repairs and service', naira(asset.spent)], ['Cost lines', costs.words(asset.costLines)],
                ]} />
                <section className='mp-section'>
                    <h3 className='ux-section'>Service plans</h3>
                    {plans.length ? <ul className='mp-history'>{plans.map((p) => <li key={p._id}>{may.maintain ? <button type='button' className='ux-row-button mp-inline' onClick={() => onForm({ kind: 'plan', plan: p })}>{p.name}</button> : p.name}{`, ${everyWords(p).toLowerCase()}. `}{p.due.status === 'stopped' ? null : `Due ${dueWords(p)}. `}<Tag tone={DUE[p.due.status][1]}>{DUE[p.due.status][0]}</Tag></li>)}</ul> : <p className='ux-note'>No plan yet.</p>}
                </section>
                <section className='mp-section'>
                    <h3 className='ux-section'>Work orders</h3>
                    {jobs.length ? <ul className='mp-history'>{jobs.map((j) => <li key={j._id}><button type='button' className='ux-row-button mp-inline' onClick={() => onJob(j._id)}>{j.jobNo}</button>{`, ${j.title}, ${j.status === 'done' ? j.doneDay : timeOf(j.createdAt)}${j.cost.total ? `, ${naira(j.cost.total)}` : ''} `}<Tag tone={JOB[j.status]?.[1]}>{JOB[j.status]?.[0]}</Tag></li>)}</ul> : <p className='ux-note'>None yet.</p>}
                </section>
                <section className='mp-section'>
                    <h3 className='ux-section'>Who has had it</h3>
                    {history.length ? history.map((c) => (
                        <div key={c._id} className='mp-stop'>
                            <div className='mp-stop-head'><div><strong>{c.holder.name}</strong>{`, ${c.day}${c.returned ? ` to ${c.returned.day}` : ' until now'}`}</div>{c.live ? <Tag tone='good'>Has it</Tag> : null}</div>
                            <p className='ux-note'>{[`Received by ${c.receivedBy}, ${c.condition.toLowerCase()}`, c.note, c.returned ? `Returned ${c.returned.condition.toLowerCase()}${c.returned.to ? `, to ${c.returned.to}` : ''}` : '', c.returned?.note, `Recorded by ${page.who(c.createdBy)}, ${timeOf(c.createdAt)}`].filter(Boolean).join('. ')}</p>
                            <div><Button small onClick={() => setProof(c)}>See the proof</Button></div>
                        </div>
                    )) : <p className='ux-note'>It has not been handed over yet.</p>}
                </section>
            </SlideOver>
            {proof ? <Proof row={proof} page={page} onClose={() => setProof(null)} /> : null}
        </>
    )
}

export default AssetSide
