import { useState } from 'react'
import { Button, Dialog, Field, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { Facts, History, nameAndId, naira, newKey, Problem, qty, timeOf } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import useBudgetCheck from '../Shared/budgetCheck'
import { JOB, KIND, titled } from './careWords'

const FinishForm = ({ job, data, page, onClose }) => {
    const plan = data.plans.find((p) => p._id === job.planId)
    const asset = data.assets.find((a) => a._id === job.assetId)
    const [form, setForm] = useState({ day: data.today, result: '', meter: plan?.meter || (asset?.meters.hours && !asset.meters.km ? 'hours' : 'km'), value: '' })
    const [problem, setProblem] = useState('')
    const last = asset?.meters[form.meter]
    const save = async () => {
        setProblem('')
        const resp = await page.send('jobs/finish', { id: job._id, day: form.day, result: form.result, ...(form.value !== '' ? { reading: { meter: form.meter, value: form.value } } : {}) }, { quiet: true })
        if (resp.ok) onClose(); else setProblem(resp.mess)
    }
    return (
        <Dialog wide title={`Finish ${job.jobNo}`} onClose={onClose} onSubmit={save} footer={<><Button onClick={onClose}>Go back</Button><Button type='submit' variant='primary' disabled={!!page.busy}>{page.busy ? 'Finishing...' : 'Finish it'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <Field label='Day the work was done'><input required type='date' max={data.today} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} /></Field>
                    <Field label='Meter'><select disabled={!!plan?.meter} value={form.meter} onChange={(e) => setForm({ ...form, meter: e.target.value })}><option value='km'>Kilometres</option><option value='hours'>Hours</option></select></Field>
                    <Field label='It reads' hint={[plan?.meter ? 'Needed to work out the next one.' : 'Optional.', last ? `Last time ${qty(last.value)} on ${last.day}.` : ''].filter(Boolean).join(' ')}><input required={!!plan?.meter} type='number' inputMode='decimal' min='0' step='any' value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
                    <Field label='What was done' wide><textarea rows={3} maxLength={2000} value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value })} /></Field>
                </div>
                {job.parts.length ? <p>{`These leave stock on that day: ${job.parts.map((p) => `${qty(p.quantity)} ${p.name} from ${p.location}`).join(', ')}.`}</p> : null}
            </div>
        </Dialog>
    )
}

const BillForm = ({ job, data, page, onClose }) => {
    const { guard, budgetDialog } = useBudgetCheck()
    const [key] = useState(newKey)
    const [form, setForm] = useState({ from: data.bills.length || !data.may.bill ? 'have' : 'new', billId: '', vendorId: '', amount: '', vendorInvoiceNo: '', postingDate: data.today, dueDate: '', description: job.title })
    const [problem, setProblem] = useState('')
    const bind = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }) })
    const save = async () => {
        setProblem('')
        const { vendorId, amount, vendorInvoiceNo, postingDate, dueDate, description } = form
        const resp = form.from === 'have'
            ? await page.send('jobs/bill', { id: job._id, billId: form.billId }, { quiet: true })
            : await guard((extra) => page.send('jobs/bill', { id: job._id, key, newBill: { vendorId, amount, vendorInvoiceNo, postingDate, dueDate, description }, ...extra }, { quiet: true }), `Bill for ${job.jobNo}`)
        if (resp.ok) onClose(); else setProblem(resp.mess)
    }
    return (
        <>
            <Dialog wide title={`Put a bill on ${job.jobNo}`} onClose={onClose} onSubmit={save} footer={<><Button onClick={onClose}>Go back</Button><Button type='submit' variant='primary' disabled={!!page.busy || (form.from === 'have' && !form.billId)}>{page.busy ? 'Saving...' : form.from === 'have' ? 'Add the bill' : 'Post the bill'}</Button></>}>
                <Problem>{problem}</Problem>
                <div className='ux-grid'>
                    {data.may.bill ? <Field label='The bill'><select {...bind('from')}><option value='have'>Is already in Customers and Vendors</option><option value='new'>Is new</option></select></Field> : null}
                    {form.from === 'have' ? <Field label='Which one' hint={data.bills.length ? undefined : 'Every bill is on a work order already, or none was posted.'}><select {...bind('billId')}><option value=''>Choose a bill</option>{data.bills.map((b) => <option key={b.id} value={b.id}>{`${b.billNo}, ${b.vendorName}, ${naira(b.total)}, ${b.day}`}</option>)}</select></Field> : (
                        <>
                            <Field label='Vendor'><select required {...bind('vendorId')}><option value=''>Choose the vendor</option>{data.vendors.map((v) => <option key={v.id} value={v.id}>{nameAndId(v.name, v.no)}</option>)}</select></Field>
                            <Field label='Amount'><input required type='number' inputMode='decimal' min='0.01' step='any' {...bind('amount')} /></Field>
                            <Field label='Their invoice number'><input maxLength={60} {...bind('vendorInvoiceNo')} /></Field>
                            <Field label='Bill date'><input required type='date' max={data.today} {...bind('postingDate')} /></Field>
                            <Field label='Due' hint='Empty follows the vendor’s terms.'><input type='date' min={form.postingDate} {...bind('dueDate')} /></Field>
                            <Field label='What it is for' wide><input maxLength={200} {...bind('description')} /></Field>
                        </>
                    )}
                </div>
            </Dialog>
            {budgetDialog}
        </>
    )
}

const ASK = {
    cancel: { title: 'Cancel', path: 'jobs/status', body: { to: 'cancelled' }, label: 'Cancel it', text: 'Nothing leaves stock. It stays in the list as cancelled.', danger: true },
    reopen: { title: 'Open again', path: 'jobs/reopen', body: {}, label: 'Open it again', text: 'Its parts go back into stock today, and the plan goes back to its last service before this one.' },
    unbill: { title: 'Take the bill off', path: 'jobs/unbill', body: {}, label: 'Take it off', text: 'The bill itself still stands in Customers and Vendors.', danger: true },
}

const JobPanel = ({ job, data, page, costs, onEdit, onAsset, onClose }) => {
    const [form, setForm] = useState('')
    const [ask, setAsk] = useState(null) // { key, reason, billId }
    const [problem, setProblem] = useState('')
    const may = data.may.maintain
    const { cost } = job
    const start = (key, more = {}) => { setProblem(''); setAsk({ key, reason: '', ...more }) }
    const run = async () => {
        const a = ASK[ask.key]
        const resp = await page.send(a.path, { id: job._id, ...a.body, reason: ask.reason, ...(ask.billId ? { billId: ask.billId } : {}) }, { quiet: true })
        if (resp.ok) setAsk(null); else setProblem(resp.mess)
    }
    return (
        <>
            <SlideOver
                wide title={job.jobNo} subtitle={job.title} onClose={onClose}
                footer={may ? <>
                    {job.live ? <><Button className='ux-push' variant='danger' onClick={() => start('cancel')}>Cancel it</Button><Button onClick={onEdit}>Change</Button></> : null}
                    {job.status === 'done' ? <Button className='ux-push' onClick={() => start('reopen')}>Open again</Button> : null}
                    {job.status !== 'cancelled' ? <Button onClick={() => setForm('bill')}>Add a bill</Button> : null}
                    {job.status === 'open' ? <Button disabled={!!page.busy} onClick={() => page.send('jobs/status', { id: job._id, to: 'started' })}>Start work</Button> : null}
                    {job.live ? <Button variant='primary' onClick={() => setForm('finish')}>Finish</Button> : null}
                </> : null}
            >
                <Facts rows={[
                    ['State', <Tag tone={JOB[job.status]?.[1]}>{JOB[job.status]?.[0]}</Tag>], ['Asset', <button type='button' className='ux-row-button mp-inline' onClick={onAsset}>{titled(job)}</button>], ['Kind', KIND[job.kind]], ['Plan', job.planName],
                    ['Opened', `${timeOf(job.createdAt)}, ${page.who(job.createdBy)}`], ['Due', job.dueDay], ['Started', job.startedAt ? `${timeOf(job.startedAt)}, ${page.who(job.startedBy)}` : ''], ['Work done on', job.status === 'done' ? job.doneDay : ''], ['Finished', job.status === 'done' ? `${timeOf(job.doneAt)}, ${page.who(job.doneBy)}` : ''],
                    ['Who does it', job.assignedTo ? page.link('employees', { person: job.assignedTo }, nameAndId(job.assignedName, job.assignedTo)) : ''], ['Cost lines', costs.words(job.costLines)], ['Notes', job.notes], ['What was done', job.status === 'done' ? job.result : ''],
                ]} />
                <section className='mp-section'>
                    <h3 className='ux-section'>What it cost</h3>
                    <Facts rows={[['Parts from stock', job.status === 'done' || !job.parts.length ? naira(cost.parts) : 'Known when it is finished'], ...(page.expected?.ref(job.jobNo) ? [[EXPECTED_LABEL, naira(page.expected.ref(job.jobNo))]] : []), ['Our own staff', naira(cost.labour)], ['Bills', naira(cost.bills)], ['Total', <strong>{naira(cost.total)}</strong>]]} />
                </section>
                {job.parts.length ? (
                    <section className='mp-section'>
                        <h3 className='ux-section'>Parts</h3>
                        <TableRoom><table className='ux-table'><thead><tr><th>Part</th><th className='is-num'>Quantity</th><th>From</th></tr></thead><tbody>{job.parts.map((p) => <tr key={`${p.productId}${p.location}`}><td>{page.link('inventory', { product: p.productId }, nameAndId(p.name, p.productId))}</td><td className='is-num'>{`${qty(p.quantity)} ${p.unit || ''}`}</td><td>{p.location}</td></tr>)}</tbody></table></TableRoom>
                    </section>
                ) : null}
                {job.labour.length ? <section className='mp-section'><h3 className='ux-section'>Our own staff</h3><ul className='mp-history'>{job.labour.map((l, i) => <li key={i}>{`${nameAndId(l.name, l.employeeId)}, ${qty(l.hours)} hours${l.rate ? ` at ${naira(l.rate)}` : ''}`}</li>)}</ul></section> : null}
                {job.bills.length ? <section className='mp-section'><h3 className='ux-section'>Bills</h3><ul className='mp-history'>{job.bills.map((b) => <li key={b.billId}>{page.link('business-partners', { doc: b.billNo }, b.billNo)}{`, ${b.vendorName}, ${naira(b.amount)} `}{may ? <Button small variant='quiet' onClick={() => start('unbill', { billId: b.billId })}>Take it off</Button> : null}</li>)}</ul></section> : null}
                <History steps={job.history} who={page.who} />
            </SlideOver>
            {form === 'finish' ? <FinishForm job={job} data={data} page={page} onClose={() => setForm('')} /> : null}
            {form === 'bill' ? <BillForm job={job} data={data} page={page} onClose={() => setForm('')} /> : null}
            {ask ? (
                <Dialog title={`${ASK[ask.key].title}: ${job.jobNo}`} onClose={() => setAsk(null)} onSubmit={run} footer={<><Button onClick={() => setAsk(null)}>Go back</Button><Button type='submit' variant={ASK[ask.key].danger ? 'danger' : 'primary'} disabled={!!page.busy || !ask.reason.trim()}>{ASK[ask.key].label}</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{ASK[ask.key].text}</p>
                    <Field label='Why'><textarea rows={3} maxLength={300} value={ask.reason} onChange={(e) => setAsk({ ...ask, reason: e.target.value })} /></Field>
                </Dialog>
            ) : null}
        </>
    )
}

export default JobPanel
