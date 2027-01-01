import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoArrowBack, IoClose, IoRefresh } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, PickMany, SearchBox, SectionHead, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, has, History, nameAndId, Problem, timeOf, useModulePage } from '../Shared/modulePage'
import { CostLinePicker } from '../Shared/costLines'
import CostReports from './CostReports'

/**
 * Cost lines: the labels a workspace puts on its money, such as projects,
 * sites, funds or classes, what each earned and cost, and how pay is shared
 * between them. The server checks every right and every figure
 * (wageserver CostLines/costLines.js).
 */
const titled = (l) => (l.code ? `${l.name} (${l.code})` : l.name)
// What each kind of business usually splits its money by.
const EXAMPLES = {
    education: 'Class, Programme or Campus', healthcare: 'Ward, Unit or Programme', nonprofit: 'Grant, Fund or Programme', construction: 'Site, Project or Phase', 'professional-services': 'Project, Team or Client',
    manufacturing: 'Production line, Product range or Department', logistics: 'Route, Truck or Depot', agriculture: 'Field, Pen or Season', hospitality: 'Department, Floor or Event', restaurants: 'Branch, Event or Department',
    retail: 'Branch, Product line or Department', pharmacy: 'Branch, Product line or Department', distribution: 'Route, Depot or Product line', fuel: 'Station, Fleet account or Department',
}
const NEEDED = { none: 'Never', expenses: 'Every expense and cost account', accounts: 'Chosen accounts' }

const useSave = (page, path, onDone) => {
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const save = async (body) => {
        setBusy(true); setProblem('')
        const resp = await page.send(path, body, { quiet: true })
        setBusy(false)
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    return { problem, busy, save }
}

const TypeForm = ({ type, data, page, onClose, onDone }) => {
    const [form, setForm] = useState({ name: type?.name || '', requiredOn: type?.requiredOn || 'none', accounts: (type?.accounts || []).map(String), status: type?.status || 'active' })
    const { problem, busy, save } = useSave(page, 'types/save', onDone)
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    return (
        <Dialog wide title={type ? `Change ${type.name}` : 'Add a type'} onClose={onClose} onSubmit={() => save({ ...(type ? { id: type._id } : {}), ...form, accounts: form.accounts.map(Number) })} footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || !form.name.trim()}>{busy ? 'Saving...' : 'Save the type'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <Field label='Name' hint={`${EXAMPLES[page.industry] || 'Project, Site, Fund, Grant, Class or Ward'}, for example.`}><input required maxLength={40} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label='It has to be chosen on' hint='Records people write are refused without it. Postings the system makes by itself are not held up.'>
                    <select value={form.requiredOn} onChange={(e) => set({ requiredOn: e.target.value })}>{Object.entries(NEEDED).map(([key, words]) => <option key={key} value={key}>{key === 'none' ? 'Nothing, it is optional' : words}</option>)}</select>
                </Field>
                {form.requiredOn === 'accounts' ? <PickMany label='Accounts that need it' all='Choose accounts' options={data.accounts.map((a) => [String(a.code), `${a.name} (${a.code})`])} value={form.accounts} onChange={(accounts) => set({ accounts })} /> : null}
                {type ? <Check label='In use' note='Untick to take it off every form. What was posted with it stays in the reports.' checked={form.status === 'active'} onChange={(e) => set({ status: e.target.checked ? 'active' : 'off' })} /> : null}
            </div>
        </Dialog>
    )
}

const LineForm = ({ line, data, page, onClose, onDone }) => {
    const types = data.types.filter((t) => t.status === 'active' || t._id === line?.typeId)
    const [form, setForm] = useState({ typeId: line?.typeId || types[0]?._id || '', name: line?.name || '', code: line?.code || '', startDay: line?.startDay || '', endDay: line?.endDay || '', notes: line?.notes || '' })
    const { problem, busy, save } = useSave(page, 'lines/save', onDone)
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    return (
        <Dialog wide title={line?._id ? `Change ${line.name}` : 'Add a cost line'} onClose={onClose} onSubmit={() => save({ ...(line?._id ? { id: line._id } : {}), ...form })} footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || !form.name.trim() || !form.typeId}>{busy ? 'Saving...' : 'Save the cost line'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='ux-grid'>
                <Field label='Type'><select value={form.typeId} disabled={!!line?._id} onChange={(e) => set({ typeId: e.target.value })}>{types.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</select></Field>
                <Field label='Name'><input required maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label='Code' hint='Optional. Shown beside the name.'><input maxLength={20} value={form.code} onChange={(e) => set({ code: e.target.value })} /></Field>
                <Field label='Starts'><input type='date' value={form.startDay} onChange={(e) => set({ startDay: e.target.value })} /></Field>
                <Field label='Ends' hint='For your own planning. It takes postings until you close it.'><input type='date' min={form.startDay || undefined} value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} /></Field>
                <Field label='Notes' wide><textarea rows={2} maxLength={500} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </div>
        </Dialog>
    )
}

const SplitForm = ({ split, data, page, costs, onClose, onDone }) => {
    const [form, setForm] = useState({ employeeId: split?.employeeId || '', from: split?.from || data.today.slice(0, 7), parts: split?.parts?.length ? split.parts.map((p) => ({ ...p, percent: String(p.percent) })) : [{ costLines: [], percent: '100' }] })
    const { problem, busy, save } = useSave(page, 'splits/save', onDone)
    const total = Math.round(form.parts.reduce((n, p) => n + (Number(p.percent) || 0), 0) * 100) / 100
    const edit = (at, next) => setForm((f) => ({ ...f, parts: f.parts.map((p, i) => (i === at ? { ...p, ...next } : p)) }))
    return (
        <Dialog wide title={split?._id ? `Pay of ${nameAndId(split.employeeName, split.employeeId)}` : 'Split someone\u2019s pay'} onClose={onClose} onSubmit={() => save(form)} footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || !form.employeeId || total > 100}>{busy ? 'Saving...' : 'Save the split'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <Field label='Employee'><select required value={form.employeeId} disabled={!!split?._id} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}><option value=''>Choose someone</option>{data.employees.filter((p) => !p.left || p.id === form.employeeId).map((p) => <option key={p.id} value={p.id}>{nameAndId(p.name, p.id)}</option>)}</select></Field>
                    <Field label='From the month of' hint='Earlier months keep the split they had.'><input type='month' required value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
                </div>
                {form.parts.map((part, at) => (
                    <fieldset key={at} className='mp-box'>
                        <legend>{`Share ${at + 1}`}</legend>
                        <div className='ux-grid'>
                            <CostLinePicker costs={costs} value={part.costLines} onChange={(costLines) => edit(at, { costLines })} />
                            <Field label='Percent of the pay'><input required type='number' inputMode='decimal' min='0.01' max='100' step='0.01' value={part.percent} onChange={(e) => edit(at, { percent: e.target.value })} /></Field>
                        </div>
                        <div><Button small variant='quiet' onClick={() => setForm({ ...form, parts: form.parts.filter((_, i) => i !== at) })}><IoClose /> Take this share off</Button></div>
                    </fieldset>
                ))}
                <div className='mp-buttons'><Button small disabled={form.parts.length >= 30} onClick={() => setForm({ ...form, parts: [...form.parts, { costLines: [], percent: String(Math.max(0, 100 - total)) }] })}><IoAdd /> Add a share</Button></div>
                <p className='ux-note' role='status'>{!form.parts.length ? 'With no shares, all of the pay shows as Not tagged from that month.' : total > 100 ? `The shares come to ${total} percent. They cannot pass 100.` : total < 100 ? `${total} percent is shared. The other ${Math.round((100 - total) * 100) / 100} percent shows as Not tagged.` : 'All of the pay is shared.'}</p>
            </div>
        </Dialog>
    )
}

const CostLines = () => {
    const page = useModulePage('costLines', 'Cost lines')
    const { data, failed, load, who } = page
    const { asked, from, back } = useAskedFor('line')
    const [tab, setTab] = useKept('tab', 'lines')
    const [words, setWords] = useKept('words', '')
    const [typeId, setTypeId] = useKept('type', '')
    const [closed, setClosed] = useKept('closed', false)
    const [openId, setOpenId] = useKept('open', '')
    const [form, setForm] = useState(null) // { kind: 'type' | 'line' | 'split', it }
    const [asking, setAsking] = useState(null) // { line, reason }
    const [problem, setProblem] = useState('')
    const may = data?.may || {}
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { if (asked && data?.lines.some((l) => l._id === asked)) { setTab('lines'); setOpenId(asked) } }, [asked, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */
    // The picker on the split form, from what this page already holds.
    const costs = useMemo(() => {
        const types = (data?.types || []).filter((t) => t.status === 'active')
        const byId = new Map((data?.lines || []).map((l) => [l._id, l]))
        return { on: types.length > 0, types: types.map((t) => ({ ...t, requiredOn: 'none' })), lines: data?.lines || [], nameOf: (id) => (byId.get(id) ? titled(byId.get(id)) : 'A cost line') }
    }, [data])
    const typeName = (id) => data?.types.find((t) => t._id === id)?.name || '-'
    const rows = (data?.lines || []).filter((l) => (!typeId || l.typeId === typeId) && (closed || l.status !== 'closed') && has(l, words, ['name', 'code', 'notes']))
    const line = data?.lines.find((l) => l._id === openId)
    const none = data && !data.types.length

    return (
        <main className='ux mp'>
            <SectionHead
                title='Cost lines'
                description='Labels that follow money, such as projects, sites, funds or classes, so you see what each one earned and cost.'
                actions={<>
                    {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {may.manage && tab !== 'splits' ? <Button variant={none ? 'primary' : 'secondary'} onClick={() => setForm({ kind: 'type' })}><IoAdd /> Add a type</Button> : null}
                    {may.manage && !none && tab !== 'splits' ? <Button variant='primary' onClick={() => setForm({ kind: 'line', it: typeId ? { typeId } : null })}><IoAdd /> Add a cost line</Button> : null}
                    {may.manage && !none && tab === 'splits' ? <Button variant='primary' onClick={() => setForm({ kind: 'split' })}><IoAdd /> Split someone&apos;s pay</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading cost lines' rows={5} /></Card> : null}
            {data ? (
                <>
                    <Tabs label='What to show' value={tab} onChange={setTab} items={[{ key: 'lines', label: `Cost lines (${data.lines.filter((l) => l.status !== 'closed').length})` }, { key: 'types', label: 'Types' }, ...(may.read ? [{ key: 'reports', label: 'Reports' }] : []), ...(may.manage ? [{ key: 'splits', label: 'Pay' }] : [])]} />
                    {none && tab !== 'reports' ? <Card><Empty title='No types yet'>{may.manage ? 'Add a type first, such as Project or Fund. Then add its values, and they show on expenses, bills, purchases, journals and the other forms.' : 'Someone who manages cost lines adds the types and their values.'}</Empty></Card> : null}

                    {tab === 'lines' && !none ? (
                        <>
                            <div className='ux-toolbar'>
                                <SearchBox label='Search by name, code or note' value={words} onChange={(e) => setWords(e.target.value)} />
                                <Field label='Type'><select value={typeId} onChange={(e) => setTypeId(e.target.value)}><option value=''>Every type</option>{data.types.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</select></Field>
                                <Check label='Show closed ones' checked={closed} onChange={(e) => setClosed(e.target.checked)} />
                            </div>
                            <Card flush title='Cost lines'>
                                {rows.length ? (
                                    <Paged rows={rows} label='cost lines' keepAs='lines' resetKey={`${words}${typeId}${closed}`}>{(shown) => (
                                        <table className='ux-table'>
                                            <thead><tr><th>Name</th><th>Type</th><th>Starts</th><th>Ends</th><th>Added</th><th>State</th></tr></thead>
                                            <tbody>{shown.map((l) => (
                                                <tr key={l._id} className={l._id === asked ? 'mp-asked' : ''}>
                                                    <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpenId(l._id)}>{titled(l)}</button></td>
                                                    <td>{typeName(l.typeId)}</td><td>{l.startDay || '-'}</td><td>{l.endDay || '-'}{l.status === 'open' && l.endDay && l.endDay < data.today ? <span className='mp-sub'>Past its last day, still open</span> : null}</td><td>{timeOf(l.createdAt)}</td>
                                                    <td><Tag tone={l.status === 'closed' ? '' : 'good'}>{l.status === 'closed' ? 'Closed' : 'Open'}</Tag></td>
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    )}</Paged>
                                ) : <Empty title={words || typeId ? 'Nothing matches' : 'No cost lines yet'}>{words || typeId ? 'Try another word or type.' : may.manage ? 'Add the first one.' : 'None has been added.'}</Empty>}
                            </Card>
                        </>
                    ) : null}

                    {tab === 'types' && !none ? (
                        <Card flush title='Types'>
                            <Paged rows={data.types} label='types'>{(shown) => (
                                <table className='ux-table'>
                                    <thead><tr><th>Type</th><th className='is-num'>Open cost lines</th><th>Has to be chosen on</th><th>State</th></tr></thead>
                                    <tbody>{shown.map((t) => (
                                        <tr key={t._id}>
                                            <td>{may.manage ? <button type='button' className='ux-row-button mp-inline' onClick={() => setForm({ kind: 'type', it: t })}>{t.name}</button> : t.name}</td>
                                            <td className='is-num'>{data.lines.filter((l) => l.typeId === t._id && l.status !== 'closed').length}</td>
                                            <td>{t.requiredOn === 'accounts' && t.accounts?.length ? t.accounts.map((code) => nameAndId(data.accounts.find((a) => a.code === code)?.name, String(code))).join(', ') : NEEDED[t.requiredOn] || NEEDED.none}</td>
                                            <td><Tag tone={t.status === 'off' ? '' : 'good'}>{t.status === 'off' ? 'Not in use' : 'In use'}</Tag></td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            )}</Paged>
                        </Card>
                    ) : null}

                    {tab === 'splits' && may.manage && !none ? (
                        <Card flush title='Pay shared between cost lines' description='Pay reaches the accounts from the approved month. These shares say which cost lines it belongs to, from the month they start.'>
                            {data.splits.length ? (
                                <Paged rows={data.splits} label='splits' keepAs='splits'>{(shown) => (
                                    <table className='ux-table'>
                                        <thead><tr><th>Employee</th><th>From</th><th>Shares</th><th>Saved</th></tr></thead>
                                        <tbody>{shown.map((s) => (
                                            <tr key={s._id}>
                                                <td><button type='button' className='ux-row-button mp-inline' onClick={() => setForm({ kind: 'split', it: s })}>{nameAndId(s.employeeName, s.employeeId)}</button></td>
                                                <td>{s.from}</td>
                                                <td>{s.parts.length ? s.parts.map((p, i) => <span key={i} className='mp-sub'>{`${p.percent}% ${p.costLines.map(costs.nameOf).join(', ')}`}</span>) : 'Not split'}</td>
                                                <td>{timeOf(s.updatedAt)}<span className='mp-sub'>{who(s.updatedBy)}</span></td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                )}</Paged>
                            ) : <Empty title='No pay is split'>All pay shows as Not tagged. Split someone&apos;s pay to charge it to a project, a fund or a class.</Empty>}
                        </Card>
                    ) : null}

                    {tab === 'reports' && may.read ? <CostReports data={data} page={page} /> : null}
                </>
            ) : null}

            {form?.kind === 'type' ? <TypeForm type={form.it} data={data} page={page} onClose={() => setForm(null)} onDone={() => setForm(null)} /> : null}
            {form?.kind === 'line' ? <LineForm line={form.it} data={data} page={page} onClose={() => setForm(null)} onDone={() => setForm(null)} /> : null}
            {form?.kind === 'split' ? <SplitForm split={form.it} data={data} page={page} costs={costs} onClose={() => setForm(null)} onDone={() => setForm(null)} /> : null}

            {line && !form ? (
                <SlideOver
                    title={titled(line)} subtitle={typeName(line.typeId)} onClose={() => setOpenId('')}
                    footer={may.manage ? <>
                        <Button className='ux-push' variant={line.status === 'closed' ? 'secondary' : 'danger'} onClick={() => { setProblem(''); setAsking({ line, reason: '' }) }}>{line.status === 'closed' ? 'Open it again' : 'Close it'}</Button>
                        <Button variant='primary' onClick={() => setForm({ kind: 'line', it: line })}>Change</Button>
                    </> : null}
                >
                    {line.status === 'closed' ? <div className='mp-problem'><Notice title='Closed'>It takes no new postings. What is on it stays in the reports.</Notice></div> : null}
                    <Facts rows={[['Type', typeName(line.typeId)], ['Code', line.code], ['Starts', line.startDay], ['Ends', line.endDay], ['Added', `${timeOf(line.createdAt)}, ${who(line.createdBy)}`], ['Closed', line.status === 'closed' ? `${timeOf(line.closedAt)}, ${who(line.closedBy)}` : ''], ['Notes', line.notes]]} />
                    <History steps={line.history} who={who} />
                </SlideOver>
            ) : null}
            {asking ? (
                <Dialog
                    title={asking.line.status === 'closed' ? `Open ${asking.line.name} again?` : `Close ${asking.line.name}?`} onClose={() => setAsking(null)}
                    onSubmit={async () => { const resp = await page.send('lines/status', { id: asking.line._id, close: asking.line.status !== 'closed', reason: asking.reason }, { quiet: true }); if (resp.ok) setAsking(null); else setProblem(resp.mess) }}
                    footer={<><Button onClick={() => setAsking(null)}>Go back</Button><Button type='submit' variant={asking.line.status === 'closed' ? 'primary' : 'danger'} disabled={!!page.busy || (asking.line.status !== 'closed' && !asking.reason.trim())}>{asking.line.status === 'closed' ? 'Open it again' : 'Close it'}</Button></>}
                >
                    <Problem>{problem}</Problem>
                    <p>{asking.line.status === 'closed' ? 'It can be chosen on new records again.' : 'It takes no new postings. Reversals and depreciation of what is already on it still reach it.'}</p>
                    <Field label={asking.line.status === 'closed' ? 'Note' : 'Why'}><textarea rows={3} maxLength={300} value={asking.reason} onChange={(e) => setAsking({ ...asking, reason: e.target.value })} /></Field>
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(CostLines)
