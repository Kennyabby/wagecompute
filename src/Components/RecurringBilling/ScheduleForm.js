import { useMemo, useState } from 'react'
import { IoAdd, IoClose } from 'react-icons/io5'
import { Button, Check, Field, PickMany, SlideOver } from '../Shared/ui/kit'
import { dayOf, naira, nameAndId, Problem } from '../Shared/modulePage'

// One billing schedule: what it bills, how often and to whom. The server
// checks it all again and refuses changes that would bill a period twice.

export const CYCLES = { weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', 'half-yearly': 'Every 6 months', yearly: 'Every year', termly: 'By term' }
const LINE = { description: '', quantity: 1, unitPrice: '', taxPct: '', revenueAccount: '' }

const ScheduleForm = ({ schedule, data, accounts, page, onClose, onDone }) => {
    const [form, setForm] = useState(() => ({
        name: '', cycle: 'monthly', startDate: `${dayOf().slice(0, 7)}-01`, billFrom: dayOf(), endDate: '', billAt: 'start', prorate: true, dueDays: '', autoRun: false, notes: '',
        ...schedule,
        ...(schedule ? { dueDays: schedule.dueDays ?? '', endDate: schedule.endDate || '' } : {}),
        lines: schedule?.lines?.length ? schedule.lines : [LINE], members: schedule?.members || [], terms: schedule?.terms?.length ? schedule.terms : [{ name: '', start: '', end: '' }],
    }))
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const at = (key, i, next) => set({ [key]: form[key].map((row, n) => (n === i ? { ...row, ...next } : row)) })
    const drop = (key, i) => set({ [key]: form[key].filter((_, n) => n !== i) })
    const termly = form.cycle === 'termly'
    const fixed = !!schedule?.everBilled
    const customers = useMemo(() => data.customers.filter((c) => c.status !== 'inactive' || form.members.some((m) => m.customerId === c._id)), [data.customers, form.members])
    const each = form.lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0) * (1 + Number(l.taxPct || 0) / 100), 0)

    const save = async () => {
        setBusy(true); setProblem('')
        const { next: _n, due: _d, each: _e, everBilled: _b, history: _h, ...sent } = form
        const resp = await page.send('schedules/save', { schedule: { ...sent, ...(schedule ? { id: schedule._id } : {}) } }, { quiet: true })
        setBusy(false)
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    return (
        <SlideOver
            title={schedule ? `Change ${schedule.scheduleNo}` : 'New billing schedule'} subtitle='Each customer gets their own invoice for each period.' wide onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save schedule'}</Button></>}
        >
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <Field label='Name' hint='Such as Rent, Service charge or Term fees.'><input value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></Field>
                    <Field label='How often' hint={fixed ? 'It has billed already, so this stays.' : ''}>
                        <select value={form.cycle} disabled={fixed} onChange={(e) => set({ cycle: e.target.value })}>{Object.entries(CYCLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    </Field>
                    {termly ? null : <Field label='First period starts' hint='Every later period counts from this day.'><input type='date' disabled={fixed} value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>}
                    {schedule ? null : <Field label='Bill from' hint='Periods that ended before this day are left out.'><input type='date' value={form.billFrom} onChange={(e) => set({ billFrom: e.target.value })} /></Field>}
                    <Field label='Last day' hint='Leave empty to go on until you end it.'><input type='date' value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} /></Field>
                    <Field label='Invoice goes out'><select value={form.billAt} onChange={(e) => set({ billAt: e.target.value })}><option value='start'>At the start of the period</option><option value='end'>After the period ends</option></select></Field>
                    <Field label='Days to pay' hint='Empty uses each customer’s own terms.'><input type='number' min='0' max='366' value={form.dueDays} onChange={(e) => set({ dueDays: e.target.value })} /></Field>
                </div>
                {termly ? (
                    <fieldset className='mp-box'>
                        <legend>Terms</legend>
                        {form.terms.map((t, i) => (
                            <div key={i} className='mp-line mp-line-3'>
                                <Field label='Term'><input value={t.name} maxLength={60} placeholder='First term' onChange={(e) => at('terms', i, { name: e.target.value })} /></Field>
                                <Field label='First day'><input type='date' value={t.start} onChange={(e) => at('terms', i, { start: e.target.value })} /></Field>
                                <Field label='Last day'><input type='date' value={t.end} onChange={(e) => at('terms', i, { end: e.target.value })} /></Field>
                                <Button iconOnly variant='quiet' aria-label={`Remove term ${i + 1}`} disabled={form.terms.length === 1} onClick={() => drop('terms', i)}><IoClose /></Button>
                            </div>
                        ))}
                        <div><Button small onClick={() => set({ terms: [...form.terms, { name: '', start: '', end: '' }] })}><IoAdd /> Add a term</Button></div>
                    </fieldset>
                ) : null}
                <fieldset className='mp-box'>
                    <legend>What each customer is billed</legend>
                    {form.lines.map((l, i) => (
                        <div key={i}>
                            <div className='mp-line'>
                                <Field label='For'><input value={l.description} maxLength={120} onChange={(e) => at('lines', i, { description: e.target.value })} /></Field>
                                <Field label='Quantity'><input type='number' min='0' step='any' value={l.quantity} onChange={(e) => at('lines', i, { quantity: e.target.value })} /></Field>
                                <Field label='Price'><input type='number' min='0' step='any' value={l.unitPrice} onChange={(e) => at('lines', i, { unitPrice: e.target.value })} /></Field>
                                <Field label='Tax, percent'><input type='number' min='0' max='100' step='any' value={l.taxPct || ''} onChange={(e) => at('lines', i, { taxPct: e.target.value })} /></Field>
                                <Button iconOnly variant='quiet' aria-label={`Remove line ${i + 1}`} disabled={form.lines.length === 1} onClick={() => drop('lines', i)}><IoClose /></Button>
                            </div>
                            {accounts.length ? <Field label='Income account'><select value={l.revenueAccount || ''} onChange={(e) => at('lines', i, { revenueAccount: e.target.value })}><option value=''>The usual sales account</option>{accounts.map((a) => <option key={a.code} value={a.code}>{`${a.code}, ${a.name}`}</option>)}</select></Field> : null}
                        </div>
                    ))}
                    <div className='mp-buttons'><Button small onClick={() => set({ lines: [...form.lines, LINE] })}><IoAdd /> Add a line</Button><span className='ux-note'>{`${naira(each)} for a whole period`}</span></div>
                </fieldset>
                <fieldset className='mp-box'>
                    <legend>Who is billed</legend>
                    <PickMany label='Customers' all='Choose customers' options={customers.map((c) => [c._id, nameAndId(c.name, c.customerNo)])} value={form.members.map((m) => m.customerId)} onChange={(ids) => set({ members: ids.map((id) => form.members.find((m) => m.customerId === id) || { customerId: id, name: customers.find((c) => c._id === id)?.name, from: '', to: '' }) })} />
                    {form.members.map((m, i) => (
                        <div key={m.customerId} className='mp-line mp-line-3'>
                            <div>{m.name}</div>
                            <Field label='Billed from'><input type='date' aria-label={`${m.name} billed from`} value={m.from || ''} onChange={(e) => at('members', i, { from: e.target.value })} /></Field>
                            <Field label='Until'><input type='date' aria-label={`${m.name} billed until`} value={m.to || ''} onChange={(e) => at('members', i, { to: e.target.value })} /></Field>
                            <Button iconOnly variant='quiet' aria-label={`Remove ${m.name}`} onClick={() => drop('members', i)}><IoClose /></Button>
                        </div>
                    ))}
                    <Check label='Charge only the days in a part period' note='Someone who joins or leaves part way through pays for their days.' checked={form.prorate !== false} onChange={(e) => set({ prorate: e.target.checked })} />
                </fieldset>
                <Check label='Bill automatically' note='Invoices go out on their day without anyone pressing Bill now.' checked={!!form.autoRun} onChange={(e) => set({ autoRun: e.target.checked })} />
                <Field label='Notes' hint='Optional. Not printed.'><input value={form.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </div>
        </SlideOver>
    )
}

export default ScheduleForm
