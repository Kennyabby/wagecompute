import { useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Dialog, Field, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, nameAndId, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { choices, download, Loaded, ModuleTabs, Open, Panel, plainChoices, Section, Sub, totalOf, useAnswer, useAsk, whyField } from '../Shared/moduleKit'
import { printPaper } from '../../utils/paperPdf'
import { undoForm } from '../Sites/siteForms'

/**
 * Grants and distributions: donors and what they agreed, money received and
 * how much of it is income, beneficiaries, what was given to them, and the
 * report a donor reads (wageserver Grants/grants.js).
 */
const REQUEST = { requested: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], rejected: ['Refused', 'bad'], withdrawn: ['Withdrawn', ''] }
const KIND = { goods: 'Goods', cash: 'Cash', service: 'Service' }
const BUDGET = { approved: ['Approved', 'good'], requested: ['Waiting for approval', 'warn'], draft: ['Not sent for approval', 'warn'], rejected: ['Refused', 'bad'] }
const tagOf = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
const cents = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const PEOPLE = ['name', 'kind', 'programme', 'place', 'phone', 'size']

/** What the donor reads: budget against spending, money received, who was reached. */
const DonorReport = ({ grant, page, today, onClose }) => {
    const [draft, setDraft] = useState({ from: grant.startDay, to: today < grant.endDay ? today : grant.endDay })
    const [asked, setAsked] = useState(draft)
    const look = useAnswer(page, 'report', { id: grant._id, ...asked })
    const a = look.answer
    const heads = ['Account', ['Budget'], ['These dates'], ['To date'], ['Left']]
    const line = (r) => [`${r.name} (${r.account})`, cents(r.budget), cents(r.period), cents(r.toDate), cents(r.left)]
    const print = async () => {
        const done = await printPaper({
            title: 'Donor report', no: grant.grantNo, lines: [`${asked.from} to ${asked.to}`], company: page.companyInfo,
            facts: [['Grant', grant.name], ['Donor', grant.donorName], ['Their reference', grant.reference], ['Agreed', `NGN ${cents(grant.amount)}`], ['Runs', `${grant.startDay} to ${grant.endDay}`], ['Kind', grant.restricted ? 'Restricted' : 'Not restricted']],
            tables: [
                { title: 'Spending against the budget', heads, rows: [...a.rows.map(line), ['Total', cents(a.budgetTotal), cents(a.spentPeriod), cents(a.spentToDate), cents(a.budgetTotal - a.spentToDate)]], totals: 1, note: a.budgetApproved ? '' : 'The budget of this grant has not been approved yet.' },
                { title: 'Money received', heads: ['Receipt', 'Day', 'Tranche', ['Amount']], rows: [...a.receipts.map((r) => [r.receiptNo, r.day, r.trancheName || '-', cents(r.amount)]), ['Total', '', '', cents(a.receivedToDate)]], totals: 1 },
                { title: 'Distributions in these dates', heads: ['Number', 'Day', 'Programme', 'Kind', ['On the list'], ['People reached'], ['Cost']], rows: a.distributions.map((g) => [g.no, g.day, g.programme || '-', KIND[g.kind], qty(g.people), qty(g.reached), cents(g.cost)]), nothing: 'None in these dates.' },
            ],
            sums: [['Received to date', cents(a.receivedToDate)], ['Spent to date', cents(a.spentToDate)], ['In hand (NGN)', cents(a.receivedToDate - a.spentToDate)]], signatures: ['Prepared by', 'Approved by'],
        })
        if (done) page.say('Donor report downloaded.')
    }
    const excel = () => download('excel', { page, title: `Donor report ${grant.grantNo}`, columns: [['Part', 'part'], ['Account, receipt or distribution', 'what'], ['Day', 'day'], ['Budget', 'budget', 'money'], ['These dates', 'period', 'money'], ['To date', 'toDate', 'money'], ['Left', 'left', 'money']], rows: [...a.rows.map((r) => ({ part: 'Spending', what: `${r.name} (${r.account})`, ...r })), ...a.receipts.map((r) => ({ part: 'Money received', what: r.receiptNo, day: r.day, toDate: r.amount })), ...a.distributions.map((g) => ({ part: 'Distribution', what: `${g.no}, ${g.programme || KIND[g.kind]}, ${qty(g.reached)} people reached`, day: g.day, period: g.cost }))], dates: { startDate: asked.from, endDate: asked.to } })
    return (
        <Dialog wide className='mp-tall' title={`Donor report, ${grant.name}`} onClose={onClose} onSubmit={() => setAsked({ ...draft })} footer={<><Button onClick={onClose}>Close</Button><Button disabled={!a} onClick={excel}><IoDownloadOutline /> Excel</Button><Button disabled={!a} onClick={print}><IoDownloadOutline /> PDF</Button></>}>
            <div className='ux-toolbar'>
                <Field label='From'><input type='date' max={draft.to} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
                <Field label='To'><input type='date' min={draft.from} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
                <Button type='submit' variant='primary' disabled={!draft.from || !draft.to || draft.to < draft.from}>Show these dates</Button>
            </div>
            <Loaded from={look} label='Working out the report'>{(r) => (
                <>
                    <Facts rows={[['Received to date', naira(r.receivedToDate)], ['Spent in these dates', naira(r.spentPeriod)], ['Spent to date', naira(r.spentToDate)], ['In hand', <strong>{naira(r.receivedToDate - r.spentToDate)}</strong>]]} />
                    <Section title='Spending against the budget' note={r.budgetApproved ? '' : 'The budget is not approved yet, so its amounts show as nothing.'} heads={heads} rows={[...r.rows.map((x) => ({ key: x.account, cells: [`${x.name} (${x.account})`, [naira(x.budget)], [naira(x.period)], [naira(x.toDate)], [naira(x.left)]] })), { key: 'all', cells: [<strong>{r.wholeBudget ? 'Total, with the part of the budget not tied to an account' : 'Total'}</strong>, [naira(r.budgetTotal)], [naira(r.spentPeriod)], [naira(r.spentToDate)], [naira(r.budgetTotal - r.spentToDate)]] }]} />
                    <Section title='Money received' heads={['Receipt', 'Day', 'Tranche', ['Amount']]} rows={r.receipts.map((x) => ({ key: x._id, cells: [x.receiptNo, x.day, x.trancheName || '-', [naira(x.amount)]] }))}>{r.receipts.length ? null : <p className='ux-note'>Nothing received yet.</p>}</Section>
                    <Section title='Distributions in these dates' heads={['Number', 'Day', 'Programme', 'Kind', ['People reached'], ['Cost'], ...(page.expected.show ? [[EXPECTED_LABEL]] : [])]} rows={r.distributions.map((g) => ({ key: g.no, cells: [g.no, g.day, g.programme || '-', KIND[g.kind], [qty(g.reached)], [naira(g.cost)], ...(page.expected.show ? [[naira(page.expected.ref(g.no))]] : [])] }))}>{r.distributions.length ? null : <p className='ux-note'>None in these dates.</p>}</Section>
                </>
            )}</Loaded>
        </Dialog>
    )
}

/** Where the money of one grant stands, from the ledger. */
const Standing = ({ grant, page, may, turn }) => {
    const look = useAnswer(page, 'standing', { id: grant._id }, turn)
    return (
        <Section title='Where the money stands'>
            <Loaded from={look} label='Adding it up'>{(s) => (
                <>
                    <Facts rows={[['Received', naira(s.received)], ['Spent on goods from stock', naira(s.materials)], ...(page.expected.show ? [[`${EXPECTED_LABEL} in it`, naira(page.expected.costLine(grant.costLineId))]] : []), ['Spent on bills and expenses', naira(s.expenses)], ['Pay', naira(s.payroll)], ['Assets bought', naira(s.assets)], ['Spent in all', <strong>{naira(s.spent)}</strong>], ...(grant.restricted ? [['Counted as income', naira(s.released)], ['Still deferred', naira(s.received - s.released)]] : [])]} />
                    {grant.restricted && s.due ? <p className='ux-note'>{`${naira(Math.abs(s.due))} ${s.due > 0 ? 'was spent and is not income yet' : 'of spending was reversed and has to leave income'}. It moves by itself once a day.`} {may.manage ? <Button small disabled={!!page.busy} onClick={async () => { await page.send('release', { id: grant._id }); look.again() }}>Move it now</Button> : null}</p> : null}
                </>
            )}</Loaded>
        </Section>
    )
}

const Grants = () => {
    const page = useModulePage('grants', 'Grants and distributions')
    const { data, send, who, link, busy, expected } = page
    const { asked, from, back } = useAskedFor('open')
    const [at, setAt] = useKept('open', null)
    const [ask, form] = useAsk(page)
    const [report, setReport] = useState(null)
    const may = data?.may || {}
    const LISTS = data ? { grant: [data.grants, 'grantNo'], given: [data.distributions, 'distributionNo'], person: [data.beneficiaries, 'beneficiaryNo'] } : {}
    useEffect(() => {
        if (!asked || !data) return
        const hit = Object.entries(LISTS).map(([kind, [list, no]]) => [kind, list.find((x) => [x._id, x[no]].includes(asked))]).find(([, x]) => x)
        const receipt = data.receipts.find((r) => [r._id, r.receiptNo].includes(asked))
        if (hit) setAt({ kind: hit[0], id: hit[1]._id }); else if (receipt) setAt({ kind: 'grant', id: receipt.grantId })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])
    const open = at && LISTS[at.kind]?.[0].find((x) => x._id === at.id)
    const close = () => setAt(null)
    const button = (kind, id, words) => (LISTS[kind][0].some((x) => x._id === id) ? <Open onClick={() => setAt({ kind, id })}>{words}</Open> : words)
    const grantButton = (r) => { const g = data.grants.find((x) => x._id === r.grantId); return button('grant', r.grantId, g ? `${g.name} (${g.grantNo})` : r.grantNo || '-') }
    const live = (data?.grants || []).filter((g) => g.status === 'active')
    const tranches = (id) => (data?.tranches || []).filter((t) => t.grantId === id && !t.dropped)

    const writeGrant = (was) => ask({
        title: was ? `Change ${was.grantNo}` : 'New grant', label: was ? 'Save the changes' : 'Save the grant', path: 'save', fixed: was ? { id: was._id } : {},
        first: was ? { name: was.name, donorId: was.donorId, reference: was.reference, amount: was.amount, restricted: was.restricted ? 'yes' : 'no', startDay: was.startDay, endDay: was.endDay, purpose: was.purpose, reports: was.reports.map((r) => ({ ...r, stays: !!r.sentDay })), tranches: tranches(was._id).map((t) => ({ id: t._id, name: t.name, dueDay: t.dueDay, amount: t.amount, condition: t.condition, stays: t.received > 0 })) } : { restricted: 'yes', startDay: data.today, tranches: [], reports: [], budget: [{}] },
        body: (f) => ({ ...f, restricted: f.restricted !== 'no' }),
        fields: (f) => [
            { name: 'name', label: 'Name', need: true, long: 80 }, { name: 'donorId', label: 'Donor', kind: 'select', need: true, options: choices(data.donors, (d) => `${d.name}${d.no ? ` (${d.no})` : ''}`), hint: 'Donors are kept as customers in Customers and Vendors.' }, { name: 'reference', label: 'Their reference', long: 80 },
            { name: 'amount', label: 'Amount agreed', kind: 'number', need: true }, { name: 'startDay', label: 'Starts', kind: 'date', need: true }, { name: 'endDay', label: 'Ends', kind: 'date', need: true, min: f.startDay },
            { name: 'restricted', label: 'May it be spent on anything?', kind: 'select', blank: false, options: [['yes', 'No, only on what was agreed'], ['no', 'Yes, it is not restricted']], hint: f.restricted === 'no' ? 'Money received is income at once.' : 'Money received waits in deferred income until it is spent.' },
            { name: 'purpose', label: 'What it is for', kind: 'area', long: 2000 },
            { name: 'tranches', label: 'Tranches', kind: 'lines', one: 'tranche', add: 'Add a tranche', keep: (t) => t.stays, cols: [{ name: 'name', label: 'Name', long: 80 }, { name: 'dueDay', label: 'Expected', kind: 'date' }, { name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'condition', label: 'Condition', long: 300 }] },
            { name: 'reports', label: 'Reports the donor expects', kind: 'lines', one: 'report', add: 'Add a report', keep: (r) => r.stays, cols: [{ name: 'day', label: 'Due', kind: 'date', need: true }, { name: 'what', label: 'What to send', wide: true }] },
            was ? null : { name: 'budget', label: `Budget, ${naira(totalOf(f.budget, 'amount'))}`, kind: 'lines', one: 'budget line', add: 'Add a line', hint: 'Drafted in Budgets, where it is approved. Spending past it is then stopped. Changes later are made there.', cols: [{ name: 'account', label: 'Account', kind: 'select', blank: 'All spending together', options: data.accounts.map((x) => [x.code, `${x.name} (${x.code})`]) }, { name: 'amount', label: 'Amount', kind: 'number', need: true }] },
        ],
        onDone: (r) => setAt({ kind: 'grant', id: r.id }),
    })
    const receive = (g) => ask({ title: 'Record money received', label: 'Save the receipt', path: 'receipts/save', first: { grantId: g?._id || '', day: data.today }, fields: (f) => [{ name: 'grantId', label: 'Grant', kind: 'select', need: true, options: choices(live, (x) => `${x.name} (${x.grantNo})`), also: () => ({ trancheId: '' }) }, { name: 'trancheId', label: 'Tranche', kind: 'select', blank: 'Not one of the tranches', options: tranches(f.grantId).filter((t) => t.received < t.amount).map((t) => [t._id, `${t.name}, ${naira(t.amount - t.received)} to come`]), also: (v) => { const t = data.tranches.find((x) => x._id === v); return t ? { amount: t.amount - t.received } : {} } }, { name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'method', label: 'Paid into', kind: 'select', need: true, options: plainChoices(data.methods || []) }, { name: 'day', label: 'Received on', kind: 'date', need: true, max: data.today }, { name: 'reference', label: 'Bank reference', long: 80 }] })
    const writePerson = (was) => ask({ title: was ? `Change ${was.name}` : 'Register a beneficiary', label: 'Save', path: 'beneficiaries/save', fixed: was ? { id: was._id } : {}, first: was ? { ...Object.fromEntries([...PEOPLE, 'note'].map((k) => [k, was[k]])), active: was.status === 'active' } : { kind: 'person', size: 1, active: true }, fields: [{ name: 'name', label: 'Name', need: true }, { name: 'kind', label: 'Kind', kind: 'select', blank: false, options: data.kinds.map((k) => [k, cap(k)]) }, { name: 'size', label: 'People in it', kind: 'number', min: 1, need: true, hint: 'One for a person. The number living in it for a household.' }, { name: 'programme', label: 'Programme', long: 80 }, { name: 'place', label: 'Place' }, { name: 'phone', label: 'Phone', long: 30 }, { name: 'note', label: 'Note', kind: 'area' }, was ? { name: 'active', kind: 'tick', label: 'Still on the programme' } : null] })
    const importPeople = () => ask({ title: 'Bring in a list of beneficiaries', label: 'Register them', path: 'beneficiaries/save', first: { rows: [] }, body: ({ rows }) => ({ rows }), check: (f) => (f.rows.length ? '' : 'Paste the rows to go on.'), fields: (f) => [{ name: 'paste', label: 'Paste rows from Excel', kind: 'area', long: 500000, hint: `Columns in this order: name, kind (${data.kinds.join(', ')}), programme, place, phone, people in it. Anyone already on the register is left out.`, also: (v) => (/\t|\n/.test(v) ? { rows: v.split(/\r?\n/).filter((r) => r.trim()).slice(0, 1000).map((r) => { const c = r.split('\t'); return Object.fromEntries(PEOPLE.map((k, i) => [k, (c[i] || '').trim()])) }) } : {}) }, { name: 'look', kind: 'node', node: <Section title={`${f.rows.length} to register`} heads={['Name', 'Kind', 'Programme', 'Place', 'Phone', ['People']]} rows={f.rows.slice(0, 10).map((r, i) => ({ key: i, cells: [r.name, r.kind || 'person', r.programme || '-', r.place || '-', r.phone || '-', [r.size || 1]] }))}>{f.rows.length > 10 ? <p className='ux-note'>The first 10 are shown.</p> : null}</Section> }] })
    const give = (g) => ask({
        title: 'Record a distribution', label: 'Save the distribution', path: 'distributions/save', first: { grantId: g?._id || '', kind: 'goods', day: data.today, chosen: [], goods: [{}] },
        body: ({ chosen, goods, ...f }) => ({ ...f, people: chosen.map((id) => ({ id })), goods: f.kind === 'goods' ? goods : [] }),
        fields: (f) => {
            const list = data.beneficiaries.filter((p) => p.status === 'active' && (!f.programme || !p.programme || p.programme.toLowerCase() === f.programme.toLowerCase()))
            return [
                { name: 'grantId', label: 'Paid from grant', kind: 'select', need: true, options: choices(live, (x) => `${x.name} (${x.grantNo})`) }, { name: 'kind', label: 'What was given', kind: 'select', blank: false, options: Object.entries(KIND) }, { name: 'day', label: 'Day', kind: 'date', need: true, max: data.today }, { name: 'programme', label: 'Programme', need: true, long: 80, hint: 'Narrows the list of beneficiaries below.' }, { name: 'place', label: 'Place' },
                f.kind === 'goods' ? { name: 'location', label: 'Taken from', kind: 'select', need: true, options: plainChoices(data.places || []) } : null,
                f.kind === 'cash' ? { name: 'each', label: 'Amount to each', kind: 'number', need: true } : null, f.kind === 'cash' ? { name: 'method', label: 'Paid from', kind: 'select', need: true, options: plainChoices(data.methods || []) } : null,
                f.kind === 'service' ? { name: 'what', label: 'Service given', need: true, long: 300, wide: true } : null, { name: 'note', label: 'Note', kind: 'area' },
                f.kind === 'goods' ? { name: 'goods', label: 'Given to each', kind: 'lines', one: 'product', add: 'Add a product', cols: [{ name: 'productId', label: 'Product', kind: 'select', need: true, options: choices(data.products || []) }, { name: 'quantity', label: 'Quantity to each', kind: 'number', need: true }] } : null,
                { name: 'chosen', label: 'Beneficiaries', kind: 'many', options: list.map((p) => [p._id, `${p.name} (${p.beneficiaryNo})${p.place ? `, ${p.place}` : ''}`]) },
                { name: 'sum', kind: 'node', node: f.chosen.length ? <p>{f.kind === 'cash' ? `${naira(f.chosen.length * (Number(f.each) || 0))} in all.` : f.kind === 'goods' ? f.goods.filter((l) => l.productId && l.quantity).map((l) => `${qty(f.chosen.length * l.quantity)} ${data.products.find((p) => p.id === l.productId)?.name}`).join(', ') : `${f.chosen.length} on the list.`}</p> : null },
            ]
        },
        check: (f) => (f.chosen.length ? '' : 'Choose who received it.'), onDone: (r) => r.id && setAt({ kind: 'given', id: r.id }),
    })
    const settings = () => ask({ title: 'Restricted accounts', label: 'Save the accounts', path: 'settings/save', first: { accounts: data.settings.accounts }, intro: 'Spending on these accounts has to name a grant. An expense, bill, purchase or month of pay without one is refused.', fields: [{ name: 'accounts', label: 'Accounts', kind: 'many', options: data.accounts.map((x) => [x.code, `${x.name} (${x.code})`]) }] })
    const decide = (r, approve) => ask({ title: `${approve ? 'Approve' : 'Refuse'} ${r.requestNo}`, label: approve ? 'Approve it' : 'Refuse it', path: 'requests/decide', fixed: { id: r._id, approve }, danger: !approve, wide: false, intro: approve ? `${naira(r.amount)} more may then be spent on this grant.` : '', body: (f) => ({ note: f.reason }), fields: [approve ? { name: 'reason', label: 'Note', kind: 'area' } : whyField()] })
    const printRegister = async (g) => {
        const done = await printPaper({ title: 'Distribution register', no: g.distributionNo, lines: [g.day], company: page.companyInfo, facts: [['Grant', `${g.grantName} (${g.grantNo})`], ['Programme', g.programme], ['Place', g.place], ['Given to each', g.kind === 'goods' ? g.goods.map((x) => `${qty(x.each ?? x.quantity / (g.shares || 1))} ${x.unit || ''} ${x.name}`).join(', ') : g.kind === 'cash' ? `NGN ${cents(g.each)}` : g.what]], tables: [{ heads: ['Number', 'Name', 'Kind', ['People'], ['Shares'], 'Collected by', 'Signature'], rows: g.people.map((p) => [p.no, p.name, cap(p.kind), qty(p.size), qty(p.shares), p.collectedBy, '']) }], signatures: ['Given out by', 'Witnessed by'] })
        if (done) page.say('Register downloaded.')
    }

    const waiting = (data?.requests || []).filter((r) => r.canDecide)
    const late = (g) => g.reports.filter((r) => !r.sentDay && r.day < data.today).length
    const tabs = (d) => [
        may.member ? {
            key: 'grants', label: 'Grants', rows: d.grants, search: ['name', 'grantNo', 'donorName', 'reference'], show: [['', 'Active'], ['closed', 'Closed'], ['all', 'Every grant']], match: (g, show) => show === 'all' || (show === 'closed' ? g.status === 'closed' : g.status === 'active'),
            heads: ['Grant', 'Donor', 'Dates', 'Kind', ['Agreed'], ['Received'], 'Budget', 'Next report', 'State'],
            cells: (g) => { const next = g.reports.find((r) => !r.sentDay); return [button('grant', g._id, `${g.name} (${g.grantNo})`), g.donorName, `${g.startDay} to ${g.endDay}`, g.restricted ? 'Restricted' : 'Not restricted', [naira(g.amount)], [naira(g.received)], g.budgetStatus ? tagOf(BUDGET, g.budgetStatus) : '-', next ? <span>{next.day}{next.day < d.today ? <> <Tag tone='bad'>Late</Tag></> : null}</span> : '-', g.status === 'closed' ? 'Closed' : <Tag tone='good'>Active</Tag>] },
            nothing: 'Add a grant to track its money, spending and reports.', actions: may.manage ? <><Button onClick={settings}>Restricted accounts</Button><Button onClick={() => receive()}>Record money received</Button><Button variant='primary' onClick={() => writeGrant()}><IoAdd /> New grant</Button></> : null,
        } : null,
        may.member ? { key: 'receipts', label: 'Money received', rows: d.receipts, search: ['receiptNo', 'grantNo', 'donorName', 'reference'], isVoid: (r) => r.status === 'taken back', heads: ['Receipt', 'Grant', 'Donor', 'Tranche', 'Received', 'Into', ['Amount'], ''], cells: (r) => [r.receiptNo, grantButton(r), r.donorName, r.trancheName || '-', <Sub under={who(r.createdBy)}>{r.day}</Sub>, <Sub under={r.reference}>{r.method}</Sub>, [naira(r.amount)], r.status === 'posted' ? (may.manage ? <Button small variant='quiet' onClick={() => ask(undoForm(`Take back ${r.receiptNo}`, 'receipts/void', r._id, d.today, 'Its ledger entry is reversed. The receipt stays in the list, crossed out.'))}>It is wrong</Button> : '') : r.backReason], nothing: 'Money received from donors shows here.', actions: may.manage ? <Button variant='primary' onClick={() => receive()}><IoAdd /> Record money received</Button> : null } : null,
        may.member ? { key: 'people', label: 'Beneficiaries', rows: d.beneficiaries, search: ['name', 'beneficiaryNo', 'programme', 'place', 'phone'], show: [['', 'On a programme'], ['left', 'Left'], ...d.kinds.map((k) => [k, cap(k)])], match: (p, show) => (show === 'left' ? p.status === 'left' : p.status === 'active' && (!show || p.kind === show)), heads: ['Beneficiary', 'Kind', ['People'], 'Programme', 'Place', 'Phone', 'Registered'], cells: (p) => [button('person', p._id, `${p.name} (${p.beneficiaryNo})`), cap(p.kind), [qty(p.size)], p.programme || '-', p.place || '-', p.phone || '-', <Sub under={who(p.createdBy)}>{timeOf(p.createdAt)}</Sub>], nothing: 'Register the people, households or communities you support.', actions: may.run ? <><Button onClick={importPeople}>Bring in a list</Button><Button variant='primary' onClick={() => writePerson()}><IoAdd /> Register one</Button></> : null } : null,
        may.member ? { key: 'given', label: 'Distributions', rows: d.distributions, search: ['distributionNo', 'grantNo', 'grantName', 'programme', 'place'], isVoid: (g) => g.status === 'taken back', heads: ['Number', 'Grant', 'Programme', 'Place', 'Day', 'What', ['On the list'], ['People reached'], ['Cost'], ...(expected.show ? [[EXPECTED_LABEL]] : [])], cells: (g) => [button('given', g._id, g.distributionNo), grantButton(g), g.programme || '-', g.place || '-', <Sub under={who(g.createdBy)}>{g.day}</Sub>, KIND[g.kind], [g.people.length], [qty(g.reached)], [g.cost ? naira(g.cost) : '-'], ...(expected.show ? [[naira(expected.ref(g.distributionNo))]] : [])], nothing: 'Record what was given, to whom, and from which grant.', actions: may.run ? <Button variant='primary' onClick={() => give()}><IoAdd /> Record a distribution</Button> : null } : null,
        may.approve || may.manage ? { key: 'requests', label: `Over budget${waiting.length ? ` (${waiting.length} to decide)` : ''}`, name: 'Requests to go over a grant', rows: d.requests, search: ['requestNo', 'budgetName', 'reason', 'forWhat'], show: [['', 'Every request'], ...Object.entries(REQUEST).map(([k, [w]]) => [k, w])], match: (r, show) => !show || r.status === show, heads: ['Request', 'Grant', 'For', 'Why', ['Amount'], 'Asked', 'State', ''], cells: (r) => [r.requestNo, grantButton(r), r.forWhat || '-', r.reason, [naira(r.amount)], <Sub under={timeOf(r.requestedAt || r.createdAt)}>{who(r.requestedBy)}</Sub>, tagOf(REQUEST, r.status), r.canDecide ? <span className='mp-buttons'><Button small onClick={() => decide(r, true)}>Approve</Button><Button small variant='quiet' onClick={() => decide(r, false)}>Refuse</Button></span> : ''], nothing: 'When spending would go over a grant, the request to allow it shows here.' } : null,
    ]
    const panel = () => {
        if (at.kind === 'grant') {
            const mine = tranches(open._id)
            const assets = data.assets.filter((x) => x.grantId === open._id)
            const active = open.status === 'active'
            return (
                <Panel title={`${open.name} (${open.grantNo})`} subtitle={`${open.donorName}, ${open.startDay} to ${open.endDay}`} onClose={close} actions={<>
                    {may.manage ? <Button className='ux-push' variant={active ? 'danger' : 'secondary'} onClick={() => ask({ title: `${active ? 'Close' : 'Open again'}: ${open.name}`, label: active ? 'Close it' : 'Open it again', path: 'status', fixed: { id: open._id, close: active }, danger: active, wide: false, intro: active ? 'Nothing new can be spent on it.' : '', fields: [whyField()] })}>{active ? 'Close' : 'Open again'}</Button> : null}
                    <Button onClick={() => setReport(open)}>Donor report</Button>
                    {may.manage && active ? <><Button onClick={() => writeGrant(open)}>Change</Button><Button onClick={() => receive(open)}>Record money received</Button></> : null}
                    {may.run && active ? <Button variant='primary' onClick={() => give(open)}>Record a distribution</Button> : null}
                </>}>
                    <Facts rows={[['State', active ? 'Active' : 'Closed'], ['Kind', open.restricted ? 'Restricted' : 'Not restricted'], ['Their reference', open.reference], ['Agreed', naira(open.amount)], ['Budget', open.budgetNo ? <span>{link('budgets', { budget: open.budgetNo }, open.budgetNo)} {tagOf(BUDGET, open.budgetStatus)}</span> : ''], ['What it is for', open.purpose]]} />
                    <Standing grant={open} page={page} may={may} turn={open.received} />
                    <Section title='Tranches' heads={['Tranche', 'Expected', 'Condition', ['Amount'], ['Received']]} rows={mine.map((t) => ({ key: t._id, cells: [t.name, <span>{t.dueDay || '-'}{t.dueDay && t.dueDay < data.today && t.received < t.amount ? <> <Tag tone='bad'>Late</Tag></> : null}</span>, t.condition || '-', [naira(t.amount)], [t.received ? naira(t.received) : '-']] }))}>{mine.length ? null : <p className='ux-note'>None set.</p>}</Section>
                    <Section title={`Reports to the donor${late(open) ? `, ${late(open)} late` : ''}`} heads={['Due', 'What', 'Sent', '']} rows={open.reports.map((r) => ({ key: r.id, cells: [<span>{r.day}{!r.sentDay && r.day < data.today ? <> <Tag tone='bad'>Late</Tag></> : null}</span>, r.what, r.sentDay || 'Not yet', may.manage ? <Button small variant='quiet' disabled={!!busy} onClick={() => (r.sentDay ? send('reports/sent', { id: open._id, reportId: r.id, sent: false }) : ask({ title: `${r.what} was sent`, path: 'reports/sent', fixed: { id: open._id, reportId: r.id, sent: true }, wide: false, first: { day: data.today }, fields: [{ name: 'day', label: 'Sent on', kind: 'date', need: true, max: data.today }] }))}>{r.sentDay ? 'Not sent after all' : 'Mark sent'}</Button> : ''] }))}>{open.reports.length ? null : <p className='ux-note'>None set.</p>}</Section>
                    <Section title='Assets bought with it' heads={['Asset', 'Bought', ['Cost'], 'Where']} rows={assets.map((x) => ({ key: x._id, cells: [link('assets', { asset: x._id }, nameAndId(x.name, x.assetNo)), String(x.purchaseDate || '-').slice(0, 10), [naira(x.acquisitionCost)], x.custodianName || x.location || '-'] }))}>{assets.length ? null : <p className='ux-note'>Choose this grant as the cost line when an asset is added, and it shows here.</p>}</Section>
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'given') return (
            <Panel title={open.distributionNo} subtitle={`${KIND[open.kind]}, ${open.day}`} onClose={close} actions={<>{open.status === 'posted' && may.run ? <Button className='ux-push' variant='danger' onClick={() => ask(undoForm(`Take back ${open.distributionNo}`, 'distributions/undo', open._id, data.today, 'Goods go back into stock and cash back to where it was paid from. The record stays, crossed out.'))}>Take it back</Button> : null}<Button onClick={() => printRegister(open)}><IoDownloadOutline /> Register PDF</Button></>}>
                <Facts rows={[['Grant', grantButton(open)], ['Programme', open.programme], ['Place', open.place], ['Recorded', `${timeOf(open.createdAt)}, ${who(open.createdBy)}`], ['Service', open.what], ['To each', open.each ? naira(open.each) : ''], ['Taken from', open.location || open.method], ['Cost', open.cost ? naira(open.cost) : ''], [EXPECTED_LABEL, expected.ref(open.distributionNo) ? naira(expected.ref(open.distributionNo)) : ''], ['People reached', qty(open.reached)], ['Taken back', open.backDay ? `${open.backDay}, ${who(open.backBy)}. ${open.backReason}` : ''], ['Note', open.note]]} />
                {open.goods.length ? <Section title='Goods' heads={['Product', ['Quantity in all']]} rows={open.goods.map((g) => ({ key: g.productId, cells: [link('inventory', { product: g.productId }, nameAndId(g.name, g.productId)), [`${qty(g.quantity)} ${g.unit || ''}`]] }))} /> : null}
                <Section title={`Who received it (${open.people.length})`} heads={['Beneficiary', 'Kind', ['People'], ['Shares']]} rows={open.people.map((p) => ({ key: p.id, cells: [button('person', p.id, `${p.name} (${p.no})`), cap(p.kind), [qty(p.size)], [qty(p.shares)]] }))} />
            </Panel>
        )
        const got = data.distributions.filter((g) => g.status === 'posted' && g.people.some((p) => p.id === open._id))
        return (
            <Panel title={`${open.name} (${open.beneficiaryNo})`} subtitle={cap(open.kind)} onClose={close} actions={may.run ? <Button onClick={() => writePerson(open)}>Change</Button> : null}>
                <Facts rows={[['State', open.status === 'active' ? 'On the programme' : 'Left'], ['People in it', qty(open.size)], ['Programme', open.programme], ['Place', open.place], ['Phone', open.phone], ['Note', open.note]]} />
                <Section title='What they received' heads={['Number', 'Day', 'What', 'Grant']} rows={got.map((g) => ({ key: g._id, cells: [button('given', g._id, g.distributionNo), g.day, KIND[g.kind], grantButton(g)] }))}>{got.length ? null : <p className='ux-note'>Nothing yet.</p>}</Section>
                <History steps={open.history} who={who} />
            </Panel>
        )
    }
    return (
        <ModuleTabs page={page} title='Grants and distributions' description='Grants with their money, budgets and reports, and what was given to the people they are for.' tabs={tabs} first='grants' from={from} back={back}>
            {open ? panel() : null}
            {report ? <DonorReport grant={report} page={page} today={data.today} onClose={() => setReport(null)} /> : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(Grants)
