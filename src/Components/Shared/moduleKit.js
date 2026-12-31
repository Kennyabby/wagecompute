import { useContext, useEffect, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoClose, IoDownloadOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { generateExcel, generatePDF } from '../../utils/exportUtils'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Paged, SearchBox, SectionHead, SlideOver, TableRoom, Tabs } from './ui/kit'
import { useKept } from './ui/place'
import { dayOf, has, naira, newKey, Problem, qty } from './modulePage'
import useBudgetCheck from './budgetCheck'
import { sendPhoto } from './proof'

// The parts Projects, Sites, Grants, Fleet, Farm and Work orders are built
// from: a form written as a list of fields, a page of tabs with one table
// each, and a report that prints from the columns it shows. The server checks
// everything again, so a rule here only saves a wasted press.

// ---------- forms ----------

export const choices = (list, words) => list.map((x) => [x.id || x._id, words ? words(x) : `${x.name}${x.no || x.id ? ` (${x.no || x.id})` : ''}`])
export const plainChoices = (list) => list.map((x) => [x, x])

const Control = ({ field: f, value, onChange }) => {
    const set = (e) => onChange(e.target.value)
    const base = { required: !!f.need, disabled: !!f.off, value: value ?? '', onChange: set }
    const control = {
        select: () => <select {...base}>{f.blank === false ? null : <option value=''>{f.blank || (f.need ? 'Choose' : 'None')}</option>}{(f.options || []).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select>,
        area: () => <textarea rows={3} maxLength={f.long || 500} {...base} />,
        number: () => <input type='number' inputMode='decimal' min={f.min ?? 0} max={f.max} step='any' {...base} />,
        date: () => <input type='date' min={f.min || undefined} max={f.max || undefined} {...base} />,
        month: () => <input type='month' max={f.max || undefined} {...base} />,
    }[f.kind] || (() => <input type='text' maxLength={f.long || 120} list={f.list} {...base} />)
    return <Field label={f.label} hint={f.hint} wide={f.wide || f.kind === 'area'}>{control()}</Field>
}

/** Rows a person adds and takes off, such as products or people. */
const Lines = ({ field: f, value = [], onChange, form }) => {
    const edit = (at, next) => onChange(value.map((l, i) => (i === at ? { ...l, ...next } : l)))
    return (
        <fieldset className='mp-box'>
            <legend>{f.label}</legend>
            {f.hint ? <p className='ux-note'>{f.hint}</p> : null}
            {value.map((line, at) => (
                <div key={line.at || line.id || at} className='mp-rows' style={{ '--cols': f.cols.map((c) => (c.wide || c.kind === 'select' ? 'minmax(150px, 2fr)' : 'minmax(90px, 1fr)')).join(' ') }}>
                    {f.cols.map((c) => { const col = typeof c.of === 'function' ? { ...c, ...c.of(line, form) } : c; return col.hide ? null : col.words ? <div key={c.name} className='mp-words'>{col.words}</div> : <Control key={c.name} field={{ ...col, wide: false }} value={line[c.name]} onChange={(v) => edit(at, { [c.name]: v, ...(c.also ? c.also(v, line) : {}) })} /> })}
                    {f.fixed || f.keep?.(line) ? null : <Button iconOnly variant='quiet' aria-label={`Take off ${f.one || 'line'} ${at + 1}`} onClick={() => onChange(value.filter((_, i) => i !== at))}><IoClose /></Button>}
                </div>
            ))}
            {f.fixed ? null : <div><Button small onClick={() => onChange([...value, { ...(f.first || {}), at: newKey() }])}><IoAdd /> {f.add || 'Add a line'}</Button></div>}
        </fieldset>
    )
}

/** Many to choose from, with a search box. */
const Many = ({ field: f, value = [], onChange }) => {
    const [words, setWords] = useState('')
    const shown = f.options.filter(([, w]) => w.toLowerCase().includes(words.trim().toLowerCase()))
    const some = shown.slice(0, 200)
    return (
        <fieldset className='mp-box'>
            <legend>{`${f.label} (${value.length} chosen)`}</legend>
            {f.hint ? <p className='ux-note'>{f.hint}</p> : null}
            {f.options.length > 8 ? <SearchBox label={`Search ${f.label.toLowerCase()}`} value={words} onChange={(e) => setWords(e.target.value)} /> : null}
            <div className='mp-choose'>{some.map(([key, w]) => <Check key={key} label={w} checked={value.includes(key)} onChange={(e) => onChange(e.target.checked ? [...value, key] : value.filter((k) => k !== key))} />)}</div>
            {shown.length > some.length ? <p className='ux-note'>{`${some.length} of ${shown.length} shown. Search to find the rest.`}</p> : null}
            {shown.length > 1 ? <div className='mp-buttons'><Button small onClick={() => onChange([...new Set([...value, ...shown.map(([k]) => k)])])}>{`Choose all ${shown.length}`}</Button>{value.length ? <Button small variant='quiet' onClick={() => onChange([])}>Choose none</Button> : null}</div> : null}
        </fieldset>
    )
}

/**
 * One form in a dialog. `fields` is a list, or a function of what is typed so
 * far, so a field can come and go. `body` turns the form into what is sent.
 * One key goes with every press, so pressing Save twice saves once.
 */
export const AskForm = ({ page, title, label = 'Save', intro, fields, first = {}, path, body, fixed = {}, danger = false, wide = true, check, folder = 'Photos', collection = '', onDone, onClose }) => {
    const { server, company } = useContext(ContextProvider)
    const { guard, budgetDialog } = useBudgetCheck()
    const [key] = useState(newKey)
    const [form, setForm] = useState(first)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const photos = useRef(new Map())
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const list = (typeof fields === 'function' ? fields(form, set) : fields || []).filter(Boolean)
    const plain = list.filter((f) => !['lines', 'many', 'node', 'tick', 'photos'].includes(f.kind))
    const stop = check ? check(form) : ''
    const save = async () => {
        setProblem('')
        const send = { ...form }
        for (const f of list.filter((x) => x.kind === 'photos')) {
            const ids = []
            for (const file of form[f.name] || []) {
                // Kept once sent, so pressing Save again does not send it twice.
                if (!photos.current.has(file)) {
                    setBusy(`Sending photo ${ids.length + 1}...`)
                    // eslint-disable-next-line no-await-in-loop
                    const sent = await sendPhoto(file, folder, collection, { company, server })
                    if (!sent.imgId) { setBusy(''); setProblem(sent.mess); return }
                    photos.current.set(file, sent.imgId)
                }
                ids.push({ imgId: photos.current.get(file) })
            }
            send[f.name] = ids
        }
        setBusy('Saving...')
        const resp = await guard((extra) => page.send(path, { key, ...fixed, ...(body ? body(send) : send), ...extra }, { quiet: true }), title)
        setBusy('')
        if (!resp.ok) { setProblem(resp.mess); return }
        onClose()
        onDone?.(resp)
    }
    return (
        <>
            <Dialog wide={wide} className='mp-tall' title={title} onClose={onClose} onSubmit={save} footer={<><Button onClick={onClose}>Go back</Button><Button type='submit' variant={danger ? 'danger' : 'primary'} disabled={!!busy || !!stop}>{busy || label}</Button></>}>
                <Problem>{problem}</Problem>
                <div className='mp-form'>
                    {intro ? <p>{intro}</p> : null}
                    {plain.length ? <div className='ux-grid'>{plain.map((f) => <Control key={f.name} field={f} value={form[f.name]} onChange={(v) => set({ [f.name]: v, ...(f.also ? f.also(v, form) : {}) })} />)}</div> : null}
                    {list.filter((f) => !plain.includes(f)).map((f) => ({
                        lines: () => <Lines key={f.name} field={f} form={form} value={form[f.name]} onChange={(v) => set({ [f.name]: v })} />,
                        many: () => <Many key={f.name} field={f} value={form[f.name]} onChange={(v) => set({ [f.name]: v })} />,
                        tick: () => <Check key={f.name} label={f.label} note={f.hint} checked={!!form[f.name]} onChange={(e) => set({ [f.name]: e.target.checked })} />,
                        photos: () => <Field key={f.name} label={f.label} hint={(form[f.name] || []).map((x) => x.name).join(', ') || f.hint}><input type='file' multiple accept='image/*,.heic,.heif' onChange={(e) => set({ [f.name]: [...(e.target.files || [])].slice(0, 10) })} /></Field>,
                        node: () => <div key={f.name}>{f.node}</div>,
                    }[f.kind])())}
                    {stop ? <p className='ux-note'>{stop}</p> : null}
                </div>
            </Dialog>
            {budgetDialog}
        </>
    )
}

export const whyField = (label = 'Why') => ({ name: 'reason', label, kind: 'area', need: true, long: 300 })

/** [ask, node]: ask({ title, path, fields, ... }) opens that form. Render node on the page. */
export const useAsk = (page) => {
    const [open, setOpen] = useState(null)
    return [(form) => setOpen({ ...form, turn: newKey() }), open ? <AskForm key={open.turn} page={page} {...open} onClose={() => setOpen(null)} /> : null]
}

// ---------- tables ----------

/** heads: words, or [words] for a column of figures. cells: the same for the values. */
export const Table = ({ heads, rows }) => (
    <table className='ux-table'>
        <thead><tr>{heads.map((h, i) => (Array.isArray(h) ? <th key={i} className='is-num'>{h[0]}</th> : <th key={i} aria-label={h ? undefined : 'What you can do'}>{h}</th>))}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.void ? 'mp-void' : ''}>{r.cells.map((c, i) => (Array.isArray(c) ? <td key={i} className='is-num'>{c[0]}</td> : <td key={i}>{c}</td>))}</tr>)}</tbody>
    </table>
)

export const Section = ({ title, note, heads, rows, children }) => (
    <section className='mp-section'>
        <h3 className='ux-section'>{title}</h3>
        {note ? <p className='ux-note'>{note}</p> : null}
        {rows?.length ? <TableRoom><Table heads={heads} rows={rows} /></TableRoom> : null}
        {children}
    </section>
)
export const Sub = ({ children, under }) => <span>{children}{under ? <span className='mp-sub'>{under}</span> : null}</span>
export const Open = ({ children, onClick }) => <button type='button' className='ux-row-button mp-inline' onClick={(e) => { e.stopPropagation(); onClick() }}>{children}</button>

/** A record in the side panel. */
export const Panel = ({ title, subtitle, onClose, actions, children }) => <SlideOver wide title={title} subtitle={subtitle} onClose={onClose} footer={actions}>{children}</SlideOver>

/**
 * A page of tabs, one table each. A tab: { key, label, name, rows, search,
 * show: [[value, words]], match(row, show), heads, cells, isVoid, nothing,
 * actions }, or { key, label, body } for a page of its own.
 */
export const ModuleTabs = ({ page, title, description, tabs, first, from, back, children }) => {
    const [tab, setTab] = useKept('tab', first)
    const [words, setWords] = useKept('words', '')
    const [show, setShow] = useKept('show', '')
    const { data, failed, load } = page
    const list = data ? tabs(data).filter(Boolean) : []
    const at = list.find((t) => t.key === tab) || list[0]
    const rows = at?.rows ? at.rows.filter((r) => (!at.match || at.match(r, show)) && has(r, words, at.search || [])) : []
    return (
        <main className='ux mp'>
            <SectionHead title={title} description={description} actions={<>
                {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                {at?.actions}
            </>} />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label={`Loading ${title}`} rows={5} /></Card> : null}
            {at ? (
                <>
                    <Tabs label='What to show' value={at.key} onChange={(t) => { setShow(''); setTab(t) }} items={list.map((t) => ({ key: t.key, label: t.label }))} />
                    {at.above}
                    {at.body || (
                        <>
                            <div className='ux-toolbar'>
                                <SearchBox label='Search' value={words} onChange={(e) => setWords(e.target.value)} />
                                {at.show ? <Field label='Show'><select value={show} onChange={(e) => setShow(e.target.value)}>{at.show.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></Field> : null}
                                {at.tools}
                            </div>
                            <Card flush title={at.name || at.label}>
                                {rows.length ? <Paged key={at.key} rows={rows} label={(at.name || at.label).toLowerCase()} keepAs={at.key} resetKey={`${words}${show}`}>{(shown) => <Table heads={at.heads} rows={shown.map((r, i) => ({ key: r._id || r.id || i, void: at.isVoid?.(r), cells: at.cells(r) }))} />}</Paged>
                                    : <Empty title={words || show ? 'Nothing matches' : `No ${(at.name || at.label).toLowerCase()} yet`}>{words || show ? 'Try another word or choice.' : at.nothing}</Empty>}
                            </Card>
                        </>
                    )}
                </>
            ) : null}
            {data ? children : null}
        </main>
    )
}

// ---------- reports ----------

const MONEY = { money: naira, num: qty, percent: (n) => (n === null || n === undefined || n === '' ? '-' : `${qty(n)}%`) }
export const totalOf = (rows, key) => Math.round(rows.reduce((n, r) => n + (Number(r[key]) || 0), 0) * 100) / 100

/** Downloads rows as they are shown. columns: [heading, key, money|num|percent, cell]. */
export const download = async (as, { page, title, columns, rows, totals, dates, filters = {} }) => {
    const named = columns.map(([name, reference, kind]) => ({ name, reference, numeric: ['money', 'num'].includes(kind) }))
    const words = rows.map((r) => Object.fromEntries(columns.map(([, key, kind]) => [key, kind === 'percent' ? MONEY.percent(r[key]) : r[key] ?? ''])))
    const all = totals ? [...words, { ...Object.fromEntries(columns.map(([, key, kind], i) => [key, i === 0 ? 'Total' : totals.includes(key) ? totalOf(rows, key) : ''])) }] : words
    const done = await (as === 'pdf' ? generatePDF(all, named, page.companyInfo, dates, title, filters, { totalsRow: !!totals }) : generateExcel(all, named, page.companyInfo, dates, title, filters, false, { skipAutoTotals: true }))
    if (done !== false) page.say(`${title} downloaded.`)
}
export const Downloads = (props) => <><Button onClick={() => download('pdf', props)}><IoDownloadOutline /> PDF</Button><Button onClick={() => download('excel', props)}><IoDownloadOutline /> Excel</Button></>

/** The report's table on screen, from the same columns it prints. */
export const ReportTable = ({ columns, rows, totals, label = 'rows' }) => {
    const cell = (r, [, key, kind, words]) => (words ? words(r) : MONEY[kind] ? MONEY[kind](r[key]) : r[key] || '-')
    const heads = columns.map(([name, , kind]) => (MONEY[kind] ? [name] : name))
    const line = (r, i) => ({ key: r._id || r.id || i, cells: columns.map((c) => (MONEY[c[2]] ? [cell(r, c)] : cell(r, c))) })
    const sum = totals && rows.length > 1 ? { key: 'total', cells: columns.map((c, i) => { const words = i === 0 ? <strong>Total</strong> : totals.includes(c[1]) ? <strong>{MONEY[c[2]](totalOf(rows, c[1]))}</strong> : ''; return MONEY[c[2]] ? [words] : words }) } : null
    return <Paged rows={rows} label={label} keepAs='report'>{(shown) => <Table heads={heads} rows={[...shown.map(line), ...(sum ? [sum] : [])]} />}</Paged>
}

/**
 * Reports of one module. kinds: { key: { name, rows(answer), columns, totals,
 * note, nothing, only(answer) } }. All kinds come in one answer, so changing
 * the report does not ask again.
 */
export const Reports = ({ page, kinds, path = 'reports', undated = false, extra = {}, tools }) => {
    const [kind, setKind] = useKept('report', Object.keys(kinds)[0])
    const [draft, setDraft] = useKept('dates', { from: `${dayOf().slice(0, 8)}01`, to: dayOf() })
    const [asked, setAsked] = useState(draft)
    const [answer, setAnswer] = useState(null)
    const [failed, setFailed] = useState('')
    const turn = useRef(0)
    const run = async () => {
        turn.current += 1
        const mine = turn.current
        setFailed(''); setAnswer(null)
        const resp = await page.ask(path, { ...(undated ? {} : asked), ...extra })
        if (mine !== turn.current) return
        if (resp.ok) setAnswer(resp); else setFailed(resp.mess)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { run() }, [asked.from, asked.to, JSON.stringify(extra)])
    const open = Object.entries(kinds).filter(([, k]) => !answer || !k.only || k.only(answer))
    const at = open.find(([key]) => key === kind)?.[1] || open[0][1]
    const rows = answer ? at.rows(answer) || [] : []
    const columns = answer && typeof at.columns === 'function' ? at.columns(answer) : at.columns
    return (
        <>
            <div className='ux-toolbar'>
                <Field label='Report'><select value={kind} onChange={(e) => setKind(e.target.value)}>{open.map(([key, k]) => <option key={key} value={key}>{k.name}</option>)}</select></Field>
                {tools}
                {undated ? null : (
                    <>
                        <Field label='From'><input type='date' max={draft.to} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
                        <Field label='To'><input type='date' min={draft.from} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
                        <Button variant='primary' disabled={!draft.from || !draft.to || draft.to < draft.from} onClick={() => setAsked({ ...draft })}>Show the report</Button>
                    </>
                )}
                {rows.length ? <Downloads page={page} title={at.name} columns={columns} rows={rows} totals={at.totals} dates={undated || at.undated ? undefined : { startDate: asked.from, endDate: asked.to }} /> : null}
            </div>
            <Card flush title={at.name} description={[undated || at.undated ? '' : `${asked.from} to ${asked.to}`, answer && at.note ? (typeof at.note === 'function' ? at.note(answer) : at.note) : ''].filter(Boolean).join('. ')}>
                {failed ? <LoadFailed onRetry={run}>{failed}</LoadFailed> : !answer ? <Loading label='Working out the report' rows={6} /> : rows.length ? <ReportTable key={at.name} columns={columns} rows={rows} totals={at.totals} label={at.name.toLowerCase()} /> : <Empty title='Nothing to show'>{at.nothing || 'Nothing was recorded in these dates.'}</Empty>}
            </Card>
        </>
    )
}

/** Loads something a panel needs of its own. */
export const useAnswer = (page, path, body, turn = '') => {
    const [state, setState] = useState({})
    const go = async () => { setState({}); const resp = await page.ask(path, body); setState(resp.ok ? { answer: resp } : { failed: resp.mess }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { if (body) go() }, [path, JSON.stringify(body), turn])
    return { ...state, again: go }
}
export const Loaded = ({ from, label, children }) => (from.failed ? <LoadFailed onRetry={from.again}>{from.failed}</LoadFailed> : from.answer ? children(from.answer) : <Loading label={label} rows={3} />)
