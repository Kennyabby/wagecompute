import { useState } from 'react'
import { IoAdd, IoClose } from 'react-icons/io5'
import { Button, Empty, Field, Notice, SlideOver, TableRoom } from '../Shared/ui/kit'
import { nameAndId, naira, newKey, Problem } from '../Shared/modulePage'

// A budget being written or revised. The periods are worked out here only to
// lay out the grid; the server works them out again (budgetRules.js).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '')
export const periodsOf = (from, to, every) => {
    if (!isDay(from) || !isDay(to) || to < from) return []
    const step = every === 'quarter' ? 3 : 1
    const out = []
    let start = from
    while (start <= to && out.length < 60) {
        const [y, m] = start.split('-').map(Number)
        const next = new Date(Date.UTC(y, m - 1 + step, 1))
        const last = new Date(next.getTime() - 864e5).toISOString().slice(0, 10)
        const end = last < to ? last : to
        out.push({ name: step === 1 ? `${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1]} to ${MONTHS[Number(end.slice(5, 7)) - 1]} ${end.slice(0, 4)}`, from: start, to: end })
        start = next.toISOString().slice(0, 10)
    }
    return out
}
const blank = () => ({ account: '', costLineId: '', amounts: [] })
const sum = (list) => list.reduce((n, a) => n + (Number(a) || 0), 0)

const BudgetForm = ({ budget, version, data, page, onClose, onDone }) => {
    const year = data.today.slice(0, 4)
    const [form, setForm] = useState({
        name: version?.name || '', from: version?.from || `${year}-01-01`, to: version?.to || `${year}-12-31`, every: version?.every || 'month', control: version?.control || 'warn', notes: version?.notes || '',
        periods: version?.every === 'custom' ? version.periods : [{ name: '', from: '', to: '' }],
        lines: version?.lines?.length ? version.lines.map((l) => ({ account: l.account ? String(l.account) : '', costLineId: l.costLineId || '', amounts: l.amounts.map((a) => (a ? String(a) : '')) })) : [blank()],
    })
    const [key] = useState(newKey)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const periods = form.every === 'custom' ? form.periods : periodsOf(form.from, form.to, form.every)
    const setLine = (at, next) => set({ lines: form.lines.map((l, i) => (i === at ? { ...l, ...next } : l)) })
    const setAmount = (at, p, value) => setLine(at, { amounts: periods.map((_, i) => (i === p ? value : form.lines[at].amounts[i] || '')) })
    const setPeriod = (at, next) => set({ periods: form.periods.map((p, i) => (i === at ? { ...p, ...next } : p)) })
    const amountsOf = (line) => periods.map((_, i) => Number(line.amounts[i]) || 0)
    const isIncome = (line) => data.accounts.find((a) => String(a.code) === line.account)?.section === 'Revenue'
    const total = form.lines.filter((l) => !isIncome(l)).reduce((n, l) => n + sum(amountsOf(l)), 0)
    const save = async () => {
        setBusy(true); setProblem('')
        const resp = await page.send('save', { ...(budget ? { id: budget._id } : { key }), name: form.name, from: form.from, to: form.to, every: form.every, control: form.control, notes: form.notes, ...(form.every === 'custom' ? { periods } : {}), lines: form.lines.filter((l) => l.account || l.costLineId || sum(l.amounts)).map((l) => ({ ...(l.account ? { account: Number(l.account) } : {}), ...(l.costLineId ? { costLineId: l.costLineId } : {}), amounts: amountsOf(l) })) }, { quiet: true })
        setBusy(false)
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    const sections = [...new Set(data.accounts.map((a) => a.section))]
    const types = [...new Set(data.costLines.map((l) => l.type))]
    return (
        <SlideOver
            wide title={budget ? `${budget.live ? 'Revise' : 'Change'} ${budget.name}` : 'New budget'} subtitle={budget?.live ? `Version ${budget.live.version} stays in force until the new one is approved.` : 'Saved as a draft. It counts once it is approved.'} onClose={onClose}
            footer={<><span className='ux-push'>Spending <strong>{naira(total)}</strong></span><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy || !form.name.trim() || !periods.length} onClick={save}>{busy ? 'Saving...' : 'Save the draft'}</Button></>}
        >
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <Field label='Name'><input maxLength={80} value={form.name} placeholder='Operations 2027' onChange={(e) => set({ name: e.target.value })} /></Field>
                    <Field label='First day'><input type='date' value={form.from} onChange={(e) => set({ from: e.target.value })} /></Field>
                    <Field label='Last day'><input type='date' min={form.from} value={form.to} onChange={(e) => set({ to: e.target.value })} /></Field>
                    <Field label='Amounts are set for each' hint='Choose your own periods for school terms or a grant.'><select value={form.every} onChange={(e) => set({ every: e.target.value })}><option value='month'>Month</option><option value='quarter'>Quarter</option><option value='custom'>Period you name</option></select></Field>
                    <Field label='When spending goes over' hint='Checked on expenses, vendor bills and purchase orders.'><select value={form.control} onChange={(e) => set({ control: e.target.value })}><option value='none'>Only show it in the reports</option><option value='warn'>Warn, and let it be saved</option><option value='block'>Stop it until someone approves more</option></select></Field>
                </div>
                {form.every === 'custom' ? (
                    <fieldset className='mp-box'>
                        <legend>Periods</legend>
                        {form.periods.map((p, i) => (
                            <div key={i} className='mp-line mp-line-3'>
                                <Field label='Name'><input maxLength={40} value={p.name} placeholder='First term' onChange={(e) => setPeriod(i, { name: e.target.value })} /></Field>
                                <Field label='From'><input type='date' min={form.from} max={form.to} value={p.from} onChange={(e) => setPeriod(i, { from: e.target.value })} /></Field>
                                <Field label='To'><input type='date' min={p.from || form.from} max={form.to} value={p.to} onChange={(e) => setPeriod(i, { to: e.target.value })} /></Field>
                                <Button iconOnly variant='quiet' aria-label={`Take period ${i + 1} off`} disabled={form.periods.length < 2} onClick={() => set({ periods: form.periods.filter((_, n) => n !== i), lines: form.lines.map((l) => ({ ...l, amounts: l.amounts.filter((_, n) => n !== i) })) })}><IoClose /></Button>
                            </div>
                        ))}
                        <div><Button small disabled={form.periods.length >= 60} onClick={() => set({ periods: [...form.periods, { name: '', from: '', to: '' }] })}><IoAdd /> Add a period</Button></div>
                    </fieldset>
                ) : null}
                <h3 className='ux-section'>Lines</h3>
                <p className='ux-note'>{`Each line follows an account${data.hasCostLines ? ', a cost line, or both. A cost line on its own follows everything spent on it' : ''}. On the inventory account it follows goods bought.`}</p>
                {!periods.length ? <Notice tone='warn' title='Choose the dates first'>The last day has to come after the first.</Notice> : !form.lines.length ? <Empty title='No lines'>Add the first one.</Empty> : (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Account</th>{data.hasCostLines ? <th>Cost line</th> : null}{periods.map((p, i) => <th key={i} className='is-num'>{p.name || `Period ${i + 1}`}</th>)}<th className='is-num'>Total</th><th>Fill</th></tr></thead>
                            <tbody>{form.lines.map((line, at) => (
                                <tr key={at}>
                                    <td><select className='ux-input mp-tag' aria-label={`Account, line ${at + 1}`} value={line.account} onChange={(e) => setLine(at, { account: e.target.value })}><option value=''>{data.hasCostLines ? 'Any spending' : 'Choose an account'}</option>{sections.map((s) => <optgroup key={s} label={s}>{data.accounts.filter((a) => a.section === s).map((a) => <option key={a.code} value={a.code}>{nameAndId(a.name, String(a.code))}</option>)}</optgroup>)}</select></td>
                                    {data.hasCostLines ? <td><select className='ux-input mp-tag' aria-label={`Cost line, line ${at + 1}`} value={line.costLineId} onChange={(e) => setLine(at, { costLineId: e.target.value })}><option value=''>All</option>{types.map((t) => <optgroup key={t} label={t}>{data.costLines.filter((l) => l.type === t && (l.status !== 'closed' || l.id === line.costLineId)).map((l) => <option key={l.id} value={l.id}>{l.name}{l.status === 'closed' ? ', closed' : ''}</option>)}</optgroup>)}</select></td> : null}
                                    {periods.map((p, i) => <td key={i} className='is-num'><input className='ux-input mp-cell' type='number' inputMode='decimal' min='0' step='any' aria-label={`${p.name || `Period ${i + 1}`}, line ${at + 1}`} value={line.amounts[i] ?? ''} onChange={(e) => setAmount(at, i, e.target.value)} /></td>)}
                                    <td className='is-num'>{naira(sum(amountsOf(line)))}</td>
                                    <td><div className='mp-buttons'>{periods.length > 1 ? <Button small disabled={!Number(line.amounts[0])} title='Puts the first amount in every period' onClick={() => setLine(at, { amounts: periods.map(() => line.amounts[0]) })}>Same in all</Button> : null}<Button small iconOnly variant='quiet' aria-label={`Take line ${at + 1} off`} onClick={() => set({ lines: form.lines.filter((_, i) => i !== at) })}><IoClose /></Button></div></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}
                <div><Button small onClick={() => set({ lines: [...form.lines, blank()] })}><IoAdd /> Add a line</Button></div>
                <Field label='Notes'><textarea rows={2} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </div>
        </SlideOver>
    )
}

export default BudgetForm
