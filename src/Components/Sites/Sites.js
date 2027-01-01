import { useContext, useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, Empty, Field, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, nameAndId, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { choices, Loaded, ModuleTabs, Open, Panel, Reports, Section, Sub, useAnswer, useAsk, whyField } from '../Shared/moduleKit'
import { printPaper } from '../../utils/paperPdf'
import { nextStates, STATE, STATE_WORDS, statusForm } from '../Projects/projectForm'
import { billClientForm, boqForm, certificateForm, contractForm, crewForm, diaryForm, issueForm, materialForm, measureForm, payContractForm, plantForm, requisitionForm, returnForm, settingsForm, siteForm, undoForm } from './siteForms'

/**
 * Construction sites: the bill of quantities, materials asked for and used,
 * crew, plant, subcontractors, certificates and the diary. The server decides
 * who sees which site and keeps money from those who may not see it
 * (wageserver Sites/sites.js).
 */
const REQ = { waiting: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], done: ['Sent', 'info'], refused: ['Refused', 'bad'], withdrawn: ['Closed', ''] }
const PAPER = { valuation: 'Certificate', advance: 'Advance', release: 'Retention released', measure: 'Measured work' }
const tagOf = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const cents = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** A month of crew before it goes to Attendance. */
const MonthDialog = ({ page, today, onClose }) => {
    const [month, setMonth] = useState(today.slice(0, 7))
    const [turn, setTurn] = useState(0)
    const [ask, form] = useAsk(page)
    const look = useAnswer(page, 'crew/month', /^\d{4}-\d\d$/.test(month) ? { month } : null, turn)
    const a = look.answer
    const send = async () => {
        const resp = await page.send('crew/send', { month })
        if (!resp.ok) return
        // HRM takes attendance from a file, so the month comes as one ready to import.
        if (resp.rows) {
            const XLSX = await import('xlsx')
            const book = XLSX.utils.book_new()
            XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Staff number', 'Name', 'Full days', 'Comment'], ...resp.rows.map((r) => [r.staffId, r.name, r.fullDays, r.comment])]), 'Attendance summary')
            XLSX.writeFile(book, `Site crew ${month}.xlsx`)
        }
        onClose()
    }
    return (
        <>
            <Dialog wide className='mp-tall' title='Send crew to payroll' onClose={onClose} onSubmit={send} footer={<><Button onClick={onClose}>Go back</Button>{a?.sent.length ? <Button onClick={() => ask({ title: `Open ${month} again`, label: 'Open it again', path: 'crew/reopen', fixed: { month }, wide: false, intro: 'Do this after its request was refused or its month was reversed in Attendance.', fields: [whyField()], onDone: () => setTurn(turn + 1) })}>Open the month again</Button> : null}<Button type='submit' variant='primary' disabled={!!page.busy || !a?.people.length}>{page.busy ? 'Sending...' : a?.hrm ? 'Send and download the file' : 'Send to Attendance'}</Button></>}>
                <div className='mp-form'>
                    <Field label='Month'><input type='month' max={today.slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
                    <Loaded from={look} label='Adding up the month'>{(m) => (
                        <>
                            <p>{m.hrm ? 'Attendance here is kept in HRM. This marks the month as sent and downloads a file to import under HRM, Attendance.' : 'Each person’s days go to Attendance for approval.'} The month’s pay is then shared between the sites they worked on.</p>
                            {m.people.length ? <Section title={`Not sent yet (${m.people.length})`} heads={['Person', ['Days'], ['Hours'], 'Pay shared by']} rows={m.people.map((p) => ({ key: p.id, cells: [nameAndId(p.name, p.id), [qty(p.days)], [qty(p.hours)], p.parts.map((x) => `${x.site} ${qty(x.percent)}%`).join(', ')] }))} /> : <Empty title='Nothing to send'>{m.sent.length ? 'Every day of this month went to payroll.' : 'No crew was recorded in this month.'}</Empty>}
                            {m.sent.length ? <Section title={`Sent (${m.sent.length})`} heads={['Person', ['Days'], ['Hours']]} rows={m.sent.map((p) => ({ key: p.id, cells: [nameAndId(p.name, p.id), [qty(p.days)], [qty(p.hours)]] }))} /> : null}
                        </>
                    )}</Loaded>
                </div>
            </Dialog>
            {form}
        </>
    )
}

const Sites = () => {
    const { fileSrc } = useContext(ContextProvider)
    const page = useModulePage('sites', 'Construction sites')
    const { data, send, who, link, busy, expected } = page
    // What is expected of the materials on the uses that match.
    const expectedOn = (fits) => (data?.uses || []).filter((u) => u.status !== 'taken back' && fits(u)).reduce((n, u) => n + expected.ref(u.useNo), 0)
    const { asked, from, back } = useAskedFor('open')
    const [at, setAt] = useKept('open', null) // { kind, id }
    const [siteId, setSiteId] = useKept('site', '')
    const [reportSite, setReportSite] = useKept('reportSite', '')
    const [ask, form] = useAsk(page)
    const [month, setMonth] = useState(false)
    const may = data?.may || {}
    const either = may.record || may.manage
    const LISTS = data ? { site: [data.sites, 'projectNo'], req: [data.requisitions, 'reqNo'], use: [data.uses, 'useNo'], contract: [data.contracts, 'contractNo'], paper: [data.papers, 'billNo'], cert: [data.valuations, 'billNo'], plant: [data.plant, 'plantNo'], diary: [data.diary, '_id'] } : {}
    useEffect(() => {
        const hit = asked && Object.entries(LISTS).map(([kind, [list, no]]) => [kind, list.find((x) => [x._id, x[no]].includes(asked))]).find(([, x]) => x)
        if (hit) setAt({ kind: hit[0], id: hit[1]._id })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])
    const open = at && LISTS[at.kind]?.[0].find((x) => x._id === at.id)
    const close = () => setAt(null)
    const button = (kind, id, words) => (LISTS[kind][0].some((x) => x._id === id) ? <Open onClick={() => setAt({ kind, id })}>{words}</Open> : words)
    const siteButton = (r) => button('site', r.siteId, `${r.siteName} (${r.siteNo})`)
    const itemName = (id) => { const i = data.boq.find((x) => x._id === id); return i ? `${i.code ? `${i.code} ` : ''}${i.description}` : '' }
    const goods = (lines) => lines.map((l) => `${qty(l.quantity)} ${l.unit || ''} ${l.name}`.replace(/ +/g, ' ')).join(', ')
    const here = siteId && data?.sites.some((s) => s._id === siteId) ? siteId : ''
    const only = (list) => list.filter((r) => !here || r.siteId === here)
    const tools = data ? <Field label='Site'><select value={here} onChange={(e) => setSiteId(e.target.value)}><option value=''>Every site</option>{choices(data.sites, (s) => `${s.name} (${s.projectNo})`).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></Field> : null
    const decide = (r, approve) => (approve ? send('requisitions/decide', { id: r._id, approve }) : ask({ title: `Refuse ${r.reqNo}`, label: 'Refuse it', path: 'requisitions/decide', fixed: { id: r._id, approve }, danger: true, wide: false, body: (f) => ({ note: f.reason }), fields: [whyField('Why, for whoever asked to read')] }))
    const photos = (d) => (d.photos?.length ? <section className='mp-section'><h3 className='ux-section'>Photos</h3>{d.photos.map((id, i) => <a key={id} href={fileSrc?.(id)} target='_blank' rel='noopener noreferrer'><img className='mp-proof' src={fileSrc?.(id)} alt={`${d.siteName} on ${d.day}, ${i + 1}`} /></a>)}</section> : null)
    const printCertificate = async (v) => {
        const site = data.sites.find((s) => s._id === v.siteId)
        const done = await printPaper({
            title: v.kind === 'valuation' ? 'Payment certificate' : PAPER[v.kind], no: v.billNo, lines: [v.day], company: page.companyInfo,
            facts: [['Site', `${v.siteName} (${v.siteNo})`], ['Client', v.customerName], ['Address', site?.site.address], ['Invoice', v.invoiceNo], ['Certified by', v.certifiedBy], ['Date', v.day]],
            tables: v.lines?.length ? [{ title: 'Work certified', heads: ['Item', 'Unit', ['To date'], ['This time'], ['Rate'], ['Amount']], rows: v.lines.map((l) => [`${l.code ? `${l.code} ` : ''}${l.description}`, l.unit, qty(l.toDate), qty(l.quantity), cents(l.rate), cents(l.amount)]) }] : [],
            sums: v.kind === 'valuation' ? [['Certified before', cents(v.before?.gross)], ['Work this time', cents(v.gross)], ...(v.tax ? [['Tax', cents(v.tax)]] : []), [`Retention ${v.retentionPercent}%`, cents(-v.retention)], ['Advance repaid', cents(-v.recovered)], ['Amount due (NGN)', cents(v.net + (v.tax || 0))]] : [['Amount due (NGN)', cents(v.gross)]],
            notes: [v.note], signatures: ['For the contractor', 'For the client'],
        })
        if (done) page.say('Certificate downloaded.')
    }

    const waiting = (data?.requisitions || []).filter((r) => r.canDecide)
    const tabs = (d) => [
        may.member ? {
            key: 'sites', label: 'Sites', rows: d.sites, search: ['name', 'projectNo', 'customerName', 'managerName'], show: [['', 'Not closed'], ['closed', 'Closed'], ['all', 'Every site']], match: (s, show) => show === 'all' || (show === 'closed' ? s.status === 'closed' : s.status !== 'closed'),
            heads: ['Site', 'Client', 'Manager', 'Stock kept in', 'Dates', ...(may.money ? [['Certified'], ['Client holds']] : []), 'State'],
            cells: (s) => [button('site', s._id, `${s.name} (${s.projectNo})`), s.customerName, s.managerName, s.site.location, `${s.startDay} to ${s.endDay || 'no end set'}`, ...(may.money ? [[naira(s.state.gross)], [s.state.held ? naira(s.state.held) : '-']] : []), tagOf(STATE, s.status)],
            nothing: 'You see the sites you work on or manage.', actions: may.manage ? <><Button onClick={() => ask(settingsForm(d))}>Settings</Button><Button variant='primary' onClick={() => ask(siteForm(d))}><IoAdd /> New site</Button></> : null,
        } : null,
        {
            key: 'reqs', label: `Requisitions${waiting.length ? ` (${waiting.length} to decide)` : ''}`, name: 'Requisitions', rows: only(d.requisitions), tools: may.member ? tools : null, search: ['reqNo', 'siteName', 'note', 'requestedBy'], show: [['', 'Every requisition'], ['mine', 'Waiting for you'], ...Object.entries(REQ).map(([k, [w]]) => [k, w])], match: (r, show) => !show || (show === 'mine' ? r.canDecide : r.status === show),
            heads: ['Requisition', 'Site', 'Materials', 'Asked for', 'Needed by', 'State', ''],
            cells: (r) => [button('req', r._id, r.reqNo), siteButton(r), goods(r.lines), <Sub under={who(r.requestedBy)}>{timeOf(r.createdAt)}</Sub>, r.neededBy, tagOf(REQ, r.status), r.canDecide ? <span className='mp-buttons'><Button small disabled={!!busy} onClick={() => decide(r, true)}>Approve</Button><Button small variant='quiet' onClick={() => decide(r, false)}>Refuse</Button></span> : r.status === 'approved' && either ? <Button small onClick={() => ask(issueForm(d, r))}>Send materials</Button> : ''],
            nothing: 'Ask for materials and the request shows here.', actions: may.request ? <Button variant='primary' onClick={() => ask(requisitionForm(d, here))}><IoAdd /> Ask for materials</Button> : null,
        },
        may.member ? {
            key: 'materials', label: 'Materials', name: 'Materials used and sent back', rows: only(d.uses), tools, search: ['useNo', 'siteName', 'note'], isVoid: (u) => u.status === 'taken back',
            heads: ['Number', 'Site', 'Day', 'Materials', 'For', ...(may.money ? [['Cost'], ...(expected.show ? [[EXPECTED_LABEL]] : [])] : []), 'What happened'],
            cells: (u) => [button('use', u._id, u.useNo), siteButton(u), <Sub under={who(u.createdBy)}>{u.day}</Sub>, goods(u.lines), itemName(u.boqId) || '-', ...(may.money ? [[u.cost ? naira(u.cost) : '-'], ...(expected.show ? [[naira(expected.ref(u.useNo))]] : [])] : []), u.status === 'returned' ? `Sent back to ${u.to}` : u.status === 'taken back' ? 'Taken back' : 'Used'],
            nothing: 'Record what the work used, and its cost goes on the site.', actions: either ? <><Button onClick={() => ask(returnForm(d, here))}>Send materials back</Button>{may.record ? <Button variant='primary' onClick={() => ask(materialForm(d, here))}><IoAdd /> Record materials used</Button> : null}</> : null,
            above: (() => { const list = d.stock.filter((x) => { const s = d.sites.find((y) => y.site.location === x.location); return s && (!here || s._id === here) }); return <Section title='In stock on site' heads={['Product', 'Where', ['Quantity']]} rows={list.map((x) => ({ key: `${x.location}${x.productId}`, cells: [link('inventory', { product: x.productId }, nameAndId(x.name, x.productId)), x.location, [qty(x.quantity)]] }))}>{list.length ? null : <p className='ux-note'>Nothing is in stock on site.</p>}</Section> })(),
        } : null,
        may.member ? {
            key: 'crew', label: 'Crew', rows: only(d.crew).filter((s) => s.crew.length), tools, search: ['siteName', 'day'],
            heads: ['Day', 'Site', ['People'], ['Days'], ['Hours'], ...(may.money ? [['Cost']] : []), 'Payroll', ''],
            cells: (s) => [s.day, siteButton(s), [s.crew.length], [qty(s.crew.reduce((n, c) => n + c.days, 0))], [qty(s.crew.reduce((n, c) => n + c.hours, 0))], ...(may.money ? [[naira(s.crew.reduce((n, c) => n + (c.cost || 0), 0))]] : []), s.batchId ? <Tag tone='good'>Sent</Tag> : 'Not sent', may.record && !s.batchId ? <Button small onClick={() => ask(crewForm(d, s.siteId, s.day))}>Change</Button> : ''],
            nothing: 'Record who worked each day. The month then goes to payroll.', actions: <>{may.manage ? <Button onClick={() => setMonth(true)}>Send a month to payroll</Button> : null}{may.record ? <Button variant='primary' onClick={() => ask(crewForm(d, here))}><IoAdd /> Record crew</Button> : null}</>,
        } : null,
        may.member ? {
            key: 'plant', label: 'Plant', rows: only(d.plant), tools, search: ['plantNo', 'assetName', 'assetNo', 'siteName', 'operator'], isVoid: (x) => x.status === 'taken back',
            heads: ['Number', 'Machine', 'Site', 'Day', ['Hours'], ...(may.money ? [['Charge']] : []), 'Operator', ''],
            cells: (x) => [x.plantNo, link('assets', { asset: x.assetId }, nameAndId(x.assetName, x.assetNo)), siteButton(x), <Sub under={who(x.createdBy)}>{x.day}</Sub>, [qty(x.hours)], ...(may.money ? [[x.amount ? naira(x.amount) : '-']] : []), x.operator || '-', x.status === 'posted' && may.manage ? <Button small variant='quiet' onClick={() => ask(undoForm(`Take back ${x.plantNo}`, 'plant/void', x._id, d.today, 'The charge comes off the site. The sheet stays in the list, crossed out.'))}>It is wrong</Button> : x.backReason || ''],
            nothing: 'Record the hours a machine worked and the site is charged for it.', actions: may.record ? <Button variant='primary' onClick={() => ask(plantForm(d, here))}><IoAdd /> Record plant</Button> : null,
        } : null,
        may.money ? {
            key: 'subs', label: 'Subcontracts', rows: only(d.contracts), tools, search: ['contractNo', 'vendorName', 'work', 'siteName'],
            heads: ['Subcontract', 'Subcontractor', 'Site', 'Work', ['Value'], ['Measured'], ['Retention held'], ['Advance left'], 'State'],
            cells: (c) => [button('contract', c._id, c.contractNo), link('business-partners', { vendor: c.vendorId }, c.vendorName), siteButton(c), c.work, [naira(c.value)], [naira(c.state.gross)], [c.state.held ? naira(c.state.held) : '-'], [c.state.advanceLeft ? naira(c.state.advanceLeft) : '-'], c.status === 'closed' ? 'Closed' : <Tag tone='good'>Open</Tag>],
            nothing: 'Add a subcontract to measure work and hold retention.', actions: may.manage ? <Button variant='primary' onClick={() => ask(contractForm(d, here))}><IoAdd /> New subcontract</Button> : null,
        } : null,
        may.money ? {
            key: 'certs', label: 'Certificates', rows: only(d.valuations), tools, search: ['billNo', 'invoiceNo', 'siteName', 'customerName'],
            heads: ['Number', 'Site', 'Client', 'Kind', 'Day', ['Work'], ['Retention'], ['Advance repaid'], ['Due'], 'Invoice'],
            cells: (v) => [button('cert', v._id, v.billNo), siteButton(v), v.customerName, PAPER[v.kind], v.day, [naira(v.gross)], [v.retention ? naira(v.retention) : '-'], [v.recovered ? naira(v.recovered) : '-'], [naira(v.net + (v.tax || 0))], link('business-partners', { doc: v.invoiceNo }, v.invoiceNo)],
            nothing: 'Open a site and press Make a certificate.',
        } : null,
        may.member ? { key: 'diary', label: 'Diary', rows: only(d.diary), tools, search: ['siteName', 'note', 'delays', 'visitors', 'day'], heads: ['Day', 'Site', 'Weather', 'What happened', 'Delays', ['Photos'], 'Written by'], cells: (x) => [button('diary', x._id, x.day), siteButton(x), x.weather || '-', x.note.length > 160 ? `${x.note.slice(0, 160)}...` : x.note, x.delays || '-', [x.photos.length || '-'], <Sub under={timeOf(x.createdAt)}>{who(x.createdBy)}</Sub>], nothing: 'Write what happened on site each day, with photos.', actions: may.record ? <Button variant='primary' onClick={() => ask(diaryForm(d, here))}><IoAdd /> Write the diary</Button> : null } : null,
        may.manage ? { key: 'reports', label: 'Reports', body: <Reports key={reportSite ? 'one' : 'all'} page={page} undated extra={reportSite ? { siteId: reportSite } : {}} kinds={reportSite ? oneSite : allSites} tools={<Field label='Site'><select value={reportSite} onChange={(e) => setReportSite(e.target.value)}><option value=''>Every site</option>{d.sites.map((s) => <option key={s._id} value={s._id}>{`${s.name} (${s.projectNo})`}</option>)}</select></Field>} /> } : null,
    ]
    const siteCell = (r) => button('site', r.id, `${r.name} (${r.no})`)
    const allSites = {
        profit: { name: 'Site profit and loss', note: 'From the start of each site', rows: (a) => (a.sites || []).map((s) => ({ ...s, expected: expectedOn((u) => u.siteNo === s.no) })), totals: ['income', 'materials', 'expected', 'expenses', 'payroll', 'cost', 'profit'], columns: [['Site', 'name', '', siteCell], ['Number', 'no'], ['Client', 'customerName'], ['State', 'status'], ['Income', 'income', 'money'], ['Materials', 'materials', 'money'], ...(expected.show ? [[EXPECTED_LABEL, 'expected', 'money']] : []), ['Bills and expenses', 'expenses', 'money'], ['Pay', 'payroll', 'money'], ['Cost', 'cost', 'money'], ['Profit', 'profit', 'money']] },
        retention: { name: 'Retention and advances, clients', rows: (a) => a.sites, totals: ['certified', 'heldByClient', 'advanceLeft', 'heldFromSubs'], columns: [['Site', 'name', '', siteCell], ['Client', 'customerName'], ['Certified', 'certified', 'money'], ['Client holds', 'heldByClient', 'money'], ['Advance to repay', 'advanceLeft', 'money'], ['We hold from subcontractors', 'heldFromSubs', 'money']] },
        subs: { name: 'Retention and advances, subcontractors', rows: (a) => a.contracts, totals: ['value', 'gross', 'retained', 'released', 'held', 'advanceLeft'], columns: [['Subcontract', 'contractNo', '', (r) => button('contract', r.id, r.contractNo)], ['Subcontractor', 'vendorName'], ['Site', 'siteName'], ['Value', 'value', 'money'], ['Measured', 'gross', 'money'], ['Retained', 'retained', 'money'], ['Released', 'released', 'money'], ['Still held', 'held', 'money'], ['Advance left', 'advanceLeft', 'money']], nothing: 'No subcontract yet.' },
    }
    const oneSite = {
        boq: { name: 'Cost against the bill of quantities', note: (a) => `${a.site.name} (${a.site.no})${a.labourWaiting ? `. ${naira(a.labourWaiting)} of labour is not in payroll yet` : ''}`, rows: (a) => (a.rows || []).map((r) => ({ ...r, expected: expectedOn((u) => u.siteNo === a.site.no && (u.boqId || '') === String(r.id || r._id || '')) })), totals: ['budget', 'materials', 'expected', 'subcontract', 'labour', 'plant', 'actual', 'left', 'contract'], columns: [['Item', 'description', '', (r) => `${r.code ? `${r.code} ` : ''}${r.description}${r.dropped ? ', taken off' : ''}`], ['Code', 'code'], ['Section', 'section'], ['Unit', 'unit'], ['Quantity', 'quantity', 'num'], ['Certified', 'certified', 'num'], ['Budget', 'budget', 'money'], ['Materials', 'materials', 'money'], ...(expected.show ? [[EXPECTED_LABEL, 'expected', 'money']] : []), ['Subcontract', 'subcontract', 'money'], ['Labour', 'labour', 'money'], ['Plant', 'plant', 'money'], ['Spent', 'actual', 'money'], ['Left', 'left', 'money'], ['Billed value', 'contract', 'money']], nothing: 'Write the bill of quantities to compare with it.' },
        accounts: { name: 'Costs in the ledger', note: 'Everything posted with the cost line of this site', rows: (a) => a.accounts, totals: ['amount'], columns: [['Account', 'name'], ['Code', 'account'], ['Amount', 'amount', 'money']], nothing: 'Nothing was posted on it yet.' },
    }

    const panel = () => {
        if (at.kind === 'site') {
            const boq = data.boq.filter((i) => i.siteId === open._id && !i.dropped)
            const live = open.status !== 'closed'
            return (
                <Panel title={`${open.name} (${open.projectNo})`} subtitle={`${open.customerName}, managed by ${open.managerName}`} onClose={close} actions={may.manage ? <>
                    {nextStates(open.status).map((to) => <Button key={to} variant={to === 'closed' ? 'danger' : 'secondary'} className={to === 'closed' ? 'ux-push' : ''} onClick={() => ask(statusForm(open, to, 'status'))}>{open.status === 'closed' ? 'Open again' : STATE_WORDS[to]}</Button>)}
                    {live ? <><Button onClick={() => ask(siteForm(data, open))}>Change</Button><Button onClick={() => ask(billClientForm(data, open, 'advance'))}>Bill an advance</Button>{open.state.held > 0 ? <Button onClick={() => ask(billClientForm(data, open, 'release'))}>Bill the retention</Button> : null}<Button variant='primary' onClick={() => ask(certificateForm(data, open))}>Make a certificate</Button></> : null}
                </> : null}>
                    <Facts rows={[['State', tagOf(STATE, open.status)], ['Client', open.customerName], ['Address', open.site.address], ['Dates', `${open.startDay} to ${open.endDay || 'no end set'}`], ['Stock kept in', open.site.location], ['Budget', open.budgetNo ? link('budgets', { budget: open.budgetNo }, open.budgetNo) : ''], ...(may.money ? [['Certified', naira(open.state.gross)], ['Client holds', naira(open.state.held)], ['Advance still to repay', naira(open.state.advanceLeft)]] : []), ['Retention', `${open.site.retentionPercent}%`], ['Notes', open.notes]]} />
                    <Section title='People' heads={['Person', 'Role']} rows={open.members.map((m) => ({ key: m.employeeId, cells: [nameAndId(m.name, m.employeeId), m.role || '-'] }))}>{open.members.length ? null : <p className='ux-note'>Nobody is listed. Only people who see every site can open it.</p>}</Section>
                    <Section title={`Bill of quantities (${boq.length})`} heads={['Item', 'Section', ['Quantity'], ...(may.money ? [['Our cost'], ['Rate billed'], ['Certified']] : [])]} rows={boq.map((i) => ({ key: i._id, cells: [itemName(i._id), i.section || '-', [`${qty(i.quantity)} ${i.unit}`], ...(may.money ? [[naira(i.costRate)], [naira(i.rate)], [qty(open.state.certified[i._id] || 0)]] : [])] }))}>{may.manage && live ? <div><Button small onClick={() => ask(boqForm(data, open))}>{boq.length ? 'Change the bill of quantities' : 'Write the bill of quantities'}</Button></div> : boq.length ? null : <p className='ux-note'>Not written yet.</p>}</Section>
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'req') {
            return (
                <Panel title={open.reqNo} subtitle={`${open.siteName} (${open.siteNo})`} onClose={close} actions={<>
                    {['waiting', 'approved'].includes(open.status) && (open.mine || may.manage) ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Close ${open.reqNo}`, label: 'Close it', path: 'requisitions/close', fixed: { id: open._id }, danger: true, wide: false, intro: 'Nothing more is sent for it.', fields: [whyField()] })}>Close it</Button> : null}
                    {open.canDecide ? <><Button onClick={() => decide(open, false)}>Refuse</Button><Button variant='primary' disabled={!!busy} onClick={() => decide(open, true)}>Approve</Button></> : null}
                    {open.status === 'approved' && either ? <>{data.hasPurchase ? <Button onClick={() => ask({ title: `Add a purchase to ${open.reqNo}`, label: 'Add it', path: 'requisitions/purchase', fixed: { id: open._id }, wide: false, intro: 'For goods that had to be bought. Receive them in Purchase, then send them to the site from here.', fields: [{ name: 'purchaseNo', label: 'Purchase number', need: true, long: 60 }] })}>Add a purchase</Button> : null}<Button variant='primary' onClick={() => ask(issueForm(data, open))}>Send materials</Button></> : null}
                </>}>
                    <Facts rows={[['State', tagOf(REQ, open.status)], ['Asked for', `${timeOf(open.createdAt)}, ${who(open.requestedBy)}`], ['Needed by', open.neededBy], ['Goes to', open.location], ['For', itemName(open.boqId)], ['Purchases', open.purchases?.length ? open.purchases.map((no, i) => <span key={no}>{i ? ', ' : ''}{link('purchase', { purchase: no }, no)}</span>) : ''], ['Note', open.note]]} />
                    <Section title='Materials' heads={['Product', ['Asked for'], ['Sent'], ['Left']]} rows={open.lines.map((l) => ({ key: l.productId, cells: [link('inventory', { product: l.productId }, nameAndId(l.name, l.productId)), [`${qty(l.quantity)} ${l.unit || ''}`], [qty(l.issued)], [qty(l.quantity - l.issued)]] }))} />
                    {open.moves?.length ? <Section title='Sent to the site' heads={['Number', 'Day', 'Materials', 'Sent by']} rows={open.moves.map((m) => ({ key: m.no, cells: [m.no, m.day, goods(m.lines), <Sub under={timeOf(m.at)}>{who(m.by)}</Sub>] }))} /> : null}
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'use') return (
            <Panel title={open.useNo} subtitle={`${open.siteName} (${open.siteNo})`} onClose={close} actions={open.status === 'posted' && may.record ? <Button variant='danger' onClick={() => ask(undoForm(`Take back ${open.useNo}`, 'materials/undo', open._id, data.today, 'The materials go back into the stock of the site and their cost comes off. The record stays, crossed out.'))}>Take it back</Button> : null}>
                <Facts rows={[['What happened', open.status === 'returned' ? `Sent back to ${open.to}` : open.status === 'taken back' ? 'Taken back' : 'Used on site'], ['Day', open.day], ['Recorded', `${timeOf(open.createdAt)}, ${who(open.createdBy)}`], ['For', itemName(open.boqId)], ['Cost', may.money && open.cost ? naira(open.cost) : ''], [EXPECTED_LABEL, may.money && expected.ref(open.useNo) ? naira(expected.ref(open.useNo)) : ''], ['Taken back', open.backDay ? `${open.backDay}, ${who(open.backBy)}. ${open.backReason}` : ''], ['Note', open.note]]} />
                <Section title='Materials' heads={['Product', ['Quantity']]} rows={open.lines.map((l) => ({ key: l.productId, cells: [link('inventory', { product: l.productId }, nameAndId(l.name, l.productId)), [`${qty(l.quantity)} ${l.unit || ''}`]] }))} />
            </Panel>
        )
        if (at.kind === 'contract') {
            const papers = data.papers.filter((p) => p.contractId === open._id && p.status !== 'failed')
            const live = open.status !== 'closed'
            return (
                <Panel title={`${open.contractNo}, ${open.vendorName}`} subtitle={`${open.work}, ${open.siteName}`} onClose={close} actions={may.manage ? <>
                    <Button className='ux-push' variant={live ? 'danger' : 'secondary'} onClick={() => ask({ title: `${live ? 'Close' : 'Open again'}: ${open.contractNo}`, label: live ? 'Close it' : 'Open it again', path: 'contracts/close', fixed: { id: open._id, open: !live }, danger: live, wide: false, fields: [whyField()] })}>{live ? 'Close' : 'Open again'}</Button>
                    {live ? <><Button onClick={() => ask(contractForm(data, open.siteId, open))}>Change</Button><Button onClick={() => ask(payContractForm(data, open, 'advance'))}>Pay an advance</Button>{open.state.held > 0 ? <Button onClick={() => ask(payContractForm(data, open, 'release'))}>Release retention</Button> : null}<Button variant='primary' onClick={() => ask(measureForm(data, open))}>Measure work</Button></> : null}
                </> : null}>
                    <Facts rows={[['State', live ? 'Open' : 'Closed'], ['Site', siteButton(open)], ['Dates', `${open.startDay} to ${open.endDay || 'no end set'}`], ['Value', naira(open.value)], ['Measured', naira(open.state.gross)], ['Retention held', `${naira(open.state.held)}, at ${open.retentionPercent}%`], ['Advance left', naira(open.state.advanceLeft)]]} />
                    <Section title='Work and rates' heads={['Work', 'For', ['Quantity'], ['Rate'], ['Measured'], ['Value']]} rows={open.lines.map((l) => ({ key: l.id, cells: [l.description, itemName(l.boqId) || '-', [`${qty(l.quantity)} ${l.unit}`], [naira(l.rate)], [qty(open.state.measured[l.id] || 0)], [naira(l.quantity * l.rate)]] }))} />
                    <Section title='Bills' heads={['Number', 'Kind', 'Day', ['Work'], ['Retention'], ['Advance'], ['To pay'], 'Bill']} rows={papers.map((p) => ({ key: p._id, cells: [button('paper', p._id, p.billNo), PAPER[p.kind], p.day, [naira(p.gross)], [p.retention ? naira(p.retention) : '-'], [p.recovered ? naira(p.recovered) : '-'], [naira(p.net)], link('business-partners', { doc: p.invoiceNo }, p.invoiceNo)] }))}>{papers.length ? null : <p className='ux-note'>Nothing billed yet.</p>}</Section>
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'cert' || at.kind === 'paper') return (
            <Panel title={open.billNo} subtitle={`${PAPER[open.kind]}, ${open.siteName} (${open.siteNo})`} onClose={close} actions={at.kind === 'cert' ? <Button onClick={() => printCertificate(open)}><IoDownloadOutline /> PDF</Button> : null}>
                <Facts rows={[[at.kind === 'cert' ? 'Client' : 'Subcontractor', open.customerName || open.vendorName], ['Subcontract', open.contractId ? button('contract', open.contractId, open.contractNo) : ''], ['Day', open.day], ['Made', `${timeOf(open.createdAt)}, ${who(open.createdBy)}`], ['Certified by', open.certifiedBy], [at.kind === 'cert' ? 'Invoice' : 'Bill', link('business-partners', { doc: open.invoiceNo }, open.invoiceNo)], ['Work', naira(open.gross)], ['Tax', open.tax ? naira(open.tax) : ''], ['Retention', open.retention ? naira(-open.retention) : ''], ['Advance repaid', open.recovered ? naira(-open.recovered) : ''], ['Due', <strong>{naira(open.net + (open.tax || 0))}</strong>], ['Note', open.note]]} />
                {open.lines?.length ? <Section title='Work' heads={['Item', ['To date'], ['This time'], ['Rate'], ['Amount']]} rows={open.lines.map((l, i) => ({ key: i, cells: [`${l.code ? `${l.code} ` : ''}${l.description}`, [`${qty(l.toDate)} ${l.unit}`], [qty(l.quantity)], [naira(l.rate)], [naira(l.amount)]] }))} /> : null}
            </Panel>
        )
        if (at.kind === 'diary') return (
            <Panel title={`${open.siteName}, ${open.day}`} subtitle='Site diary' onClose={close}>
                <Facts rows={[['Weather', open.weather], ['Visitors', open.visitors], ['Written', `${timeOf(open.createdAt)}, ${who(open.createdBy)}`], ['What happened', open.note], ['Delays', open.delays]]} />
                {photos(open)}
            </Panel>
        )
        return null
    }
    return (
        <ModuleTabs page={page} title='Construction sites' description='Materials, crew, plant, subcontractors and certificates for each site, and what it costs against the bill of quantities.' tabs={tabs} first='sites' from={from} back={back}>
            {open ? panel() : null}
            {month ? <MonthDialog page={page} today={data.today} onClose={() => setMonth(false)} /> : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(Sites)
