import { useEffect, useState } from 'react'
import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Empty, Field, LoadFailed, Loading, Paged, TableRoom } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { naira } from '../Shared/modulePage'
import LedgerEntries from '../Shared/ledgerEntries'
import { generateExcel, generatePDF } from '../../utils/exportUtils'

// What each cost line earned and cost, its trial balance, and its spending
// against budget. The figures are the server's.

const KINDS = { profit: 'Income and costs by cost line', trial: 'Trial balance of one cost line', budget: 'Spending against budget' }
const named = (l) => (l.code ? `${l.name} (${l.code})` : l.name)

const CostReports = ({ data, page }) => {
    const [kind, setKind] = useKept('report', 'profit')
    const [asked, setAsked] = useKept('span', { from: `${data.today.slice(0, 4)}-01-01`, to: data.today, typeId: data.types[0]?._id || '', id: data.lines[0]?._id || '' })
    const [draft, setDraft] = useState(asked)
    const [answer, setAnswer] = useState(null)
    const [failed, setFailed] = useState('')
    const [drill, setDrill] = useState(null) // { account, name, id, label, answer, failed }
    const lacks = (kind === 'profit' && !data.types.length) || (kind === 'trial' && !data.lines.length)

    const run = async (what = asked) => {
        setAnswer(null); setFailed('')
        const resp = await page.ask(`reports/${kind}`, what)
        if (resp.ok) setAnswer({ ...resp, kind }); else setFailed(resp.mess)
    }
    useEffect(() => { if (!lacks) run() }, [kind, asked]) // eslint-disable-line react-hooks/exhaustive-deps
    const open = async (row, column) => {
        const next = { account: row.account, name: `${row.name} (${row.account})`, id: column.id, label: named(column) }
        setDrill(next)
        const resp = await page.ask('reports/entries', { from: asked.from, to: asked.to, account: row.account, ...(column.id ? { id: column.id } : { typeId: asked.typeId }) })
        setDrill((was) => (was && was.account === next.account && was.id === next.id ? { ...next, ...(resp.ok ? { answer: resp } : { failed: resp.mess }) } : was))
    }
    const figure = (value, row, column) => (value ? <button type='button' className='ux-row-button mp-inline' title='See the entries' onClick={() => open(row, column)}>{naira(value)}</button> : '-')
    const dates = { startDate: asked.from, endDate: asked.to }
    const table = () => {
        if (answer.kind === 'profit') {
            const cols = answer.columns.map((c, i) => ({ name: named(c), reference: `c${i}`, numeric: true }))
            const line = (r) => Object.fromEntries(answer.columns.map((c, i) => [`c${i}`, r[c.id] || 0]))
            return { title: `${answer.type}, income and costs`, columns: [{ name: 'Account', reference: 'account' }, { name: 'Part', reference: 'section' }, ...cols, { name: 'Total', reference: 'total', numeric: true }], rows: [...answer.rows.map((r) => ({ account: `${r.account} ${r.name}`, section: r.section, ...line(r.by), total: r.total })), { account: 'Income less costs', section: '', ...line(answer.result), total: answer.total }] }
        }
        if (answer.kind === 'trial') return { title: `Trial balance, ${named(answer.line)}`, columns: [{ name: 'Account', reference: 'account' }, { name: 'Part', reference: 'section' }, { name: 'Debit', reference: 'debit', numeric: true }, { name: 'Credit', reference: 'credit', numeric: true }], rows: [...answer.rows.map((r) => ({ ...r, account: `${r.account} ${r.name}` })), { account: 'Total', section: '', debit: answer.debit, credit: answer.credit }] }
        return { title: 'Cost lines, spending against budget', columns: [{ name: 'Cost line', reference: 'costLineName' }, { name: 'Budget', reference: 'budget' }, { name: 'Account', reference: 'accountName' }, { name: 'From', reference: 'from' }, { name: 'To', reference: 'to' }, { name: 'Budgeted', reference: 'amount', numeric: true }, { name: 'Actual', reference: 'actual', numeric: true }, { name: 'On order', reference: 'committed', numeric: true }, { name: 'Left', reference: 'left', numeric: true }], rows: answer.rows.map((r) => ({ ...r, budget: `${r.budgetName} (${r.budgetNo})`, accountName: r.accountName || 'All spending' })), noTotal: true }
    }
    const download = async (as) => {
        const t = table()
        const done = await (as === 'pdf' ? generatePDF(t.rows, t.columns, page.companyInfo, dates, t.title, {}, { totalsRow: !t.noTotal }) : generateExcel(t.rows, t.columns, page.companyInfo, dates, t.title, {}, false, { skipAutoTotals: true }))
        if (done !== false) page.say('Report downloaded.')
    }

    return (
        <>
            <div className='ux-toolbar'>
                <Field label='Report'><select value={kind} onChange={(e) => { setAnswer(null); setKind(e.target.value) }}>{Object.entries(KINDS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
                {kind === 'profit' ? <Field label='Type'><select value={draft.typeId} onChange={(e) => setDraft({ ...draft, typeId: e.target.value })}>{data.types.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</select></Field> : null}
                {kind === 'trial' ? <Field label='Cost line'><select value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })}>{data.types.map((t) => <optgroup key={t._id} label={t.name}>{data.lines.filter((l) => l.typeId === t._id).map((l) => <option key={l._id} value={l._id}>{named(l)}{l.status === 'closed' ? ', closed' : ''}</option>)}</optgroup>)}</select></Field> : null}
                <Field label='From'><input type='date' max={draft.to} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
                <Field label='To'><input type='date' min={draft.from} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
                <Button variant='primary' disabled={!draft.from || !draft.to || draft.to < draft.from || lacks} onClick={() => setAsked({ ...draft })}>Show the report</Button>
                {answer?.rows.length ? <><Button onClick={() => download('pdf')}><IoDownloadOutline /> PDF</Button><Button onClick={() => download('excel')}><IoDownloadOutline /> Excel</Button></> : null}
            </div>
            <Card flush title={KINDS[kind]} description={`${asked.from} to ${asked.to}`}>
                {lacks ? <Empty title='Nothing to report on yet'>Add a type and its cost lines first.</Empty>
                    : failed ? <LoadFailed onRetry={() => run()}>{failed}</LoadFailed>
                        : !answer ? <Loading label='Working out the report' rows={6} />
                            : answer.off ? <Empty title='Budgets is not part of this workspace'>Add the Budgets module to set an amount for each cost line and compare what was spent.</Empty>
                                : !answer.rows.length ? <Empty title='Nothing in these dates'>{kind === 'budget' ? 'No approved budget covers a cost line in these dates.' : 'Nothing was posted. Choose other dates.'}</Empty>
                                    : kind === 'profit' ? (
                                        <TableRoom>
                                            <table className='ux-table'>
                                                <thead><tr><th>Account</th><th>Part</th>{answer.columns.map((c) => <th key={c.id || 'none'} className='is-num'>{named(c)}</th>)}<th className='is-num'>Total</th></tr></thead>
                                                <tbody>{answer.rows.map((r) => <tr key={r.account}><td>{`${r.name} (${r.account})`}</td><td>{r.section}</td>{answer.columns.map((c) => <td key={c.id || 'none'} className='is-num'>{figure(r.by[c.id], r, c)}</td>)}<td className='is-num'>{naira(r.total)}</td></tr>)}<tr><td><strong>Income less costs</strong></td><td>-</td>{answer.columns.map((c) => <td key={c.id || 'none'} className='is-num'><strong>{naira(answer.result[c.id])}</strong></td>)}<td className='is-num'><strong>{naira(answer.total)}</strong></td></tr></tbody>
                                            </table>
                                        </TableRoom>
                                    ) : kind === 'trial' ? (
                                        <TableRoom>
                                            <table className='ux-table'>
                                                <thead><tr><th>Account</th><th>Part</th><th className='is-num'>Debit</th><th className='is-num'>Credit</th></tr></thead>
                                                <tbody>{answer.rows.map((r) => <tr key={r.account}><td>{`${r.name} (${r.account})`}</td><td>{r.section}</td><td className='is-num'>{figure(r.debit, r, answer.line)}</td><td className='is-num'>{figure(r.credit, r, answer.line)}</td></tr>)}<tr><td><strong>Total</strong></td><td>-</td><td className='is-num'><strong>{naira(answer.debit)}</strong></td><td className='is-num'><strong>{naira(answer.credit)}</strong></td></tr></tbody>
                                            </table>
                                        </TableRoom>
                                    ) : (
                                        <Paged rows={answer.rows} label='lines' keepAs='budgetrows'>{(shown) => (
                                            <table className='ux-table'>
                                                <thead><tr><th>Cost line</th><th>Budget</th><th>Account</th><th>Dates</th><th className='is-num'>Budgeted</th><th className='is-num'>Actual</th><th className='is-num'>On order</th><th className='is-num'>Left</th></tr></thead>
                                                <tbody>{shown.map((r, i) => <tr key={i}><td>{r.costLineName}</td><td>{page.link('budgets', { budget: r.budgetId }, `${r.budgetName} (${r.budgetNo})`)}</td><td>{r.accountName || 'All spending'}</td><td>{`${r.from} to ${r.to}`}</td><td className='is-num'>{naira(r.amount)}</td><td className='is-num'>{naira(r.actual)}</td><td className='is-num'>{naira(r.committed)}</td><td className='is-num'>{naira(r.left)}</td></tr>)}</tbody>
                                            </table>
                                        )}</Paged>
                                    )}
            </Card>
            {kind === 'budget' && answer?.rows.length ? <p className='ux-note'>Whole budget periods that touch these dates are counted.</p> : null}
            {drill ? <LedgerEntries title={drill.name} subtitle={`${drill.label}, ${asked.from} to ${asked.to}`} answer={drill.answer} failed={drill.failed} onRetry={() => open({ account: drill.account, name: drill.name }, { id: drill.id, name: drill.label })} columns={[['Debit', 'debit'], ['Credit', 'credit']]} page={page} onClose={() => setDrill(null)} extra={<p className='ux-note'>Pay comes from the approved month and has no entry here.</p>} /> : null}
        </>
    )
}

export default CostReports
