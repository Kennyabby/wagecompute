import { useEffect } from 'react'
import { IoAdd } from 'react-icons/io5'
import { Button, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, nameAndId, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { ModuleTabs, Open, Panel, Reports, Section, Sub, choices, useAsk, whyField } from '../Shared/moduleKit'
import { BILLING, firstOf, nextStates, projectFields, STATE, STATE_WORDS, statusForm } from './projectForm'

/**
 * Projects and timesheets: projects with their people, tasks and milestones,
 * hours sent and approved, and invoices from them. The server decides which
 * projects a person sees and leaves money out for those who may not see it
 * (wageserver Projects/projects.js).
 */
const TIME = { draft: ['Not sent', ''], submitted: ['Waiting', 'warn'], approved: ['Approved', 'good'], rejected: ['Sent back', 'bad'] }
const stateTag = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const TASK = { open: ['Open', ''], done: ['Done', 'good'], dropped: ['Dropped', ''] }

const Projects = () => {
    const page = useModulePage('projects', 'Projects')
    const { data, send, who, link, busy, expected } = page
    const { asked, from, back } = useAskedFor('project')
    const [openId, setOpenId] = useKept('project', '')
    const [ask, form] = useAsk(page)
    const may = data?.may || {}
    useEffect(() => {
        const p = asked && data?.projects.find((x) => [x._id, x.projectNo].includes(asked))
        if (p) setOpenId(p._id)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])

    const project = data?.projects.find((p) => p._id === openId)
    const projectButton = (id, no, name) => (data.projects.some((p) => p._id === id) ? <Open onClick={() => setOpenId(id)}>{name ? `${name} (${no})` : no}</Open> : name || no)
    const taskName = (id) => data.tasks.find((t) => t._id === id)?.name || ''

    const writeProject = (was) => ask({ title: was ? `Change ${was.projectNo}` : 'New project', label: was ? 'Save the changes' : 'Save the project', path: 'save', first: firstOf(was, data.today), fields: projectFields(data, { was }), onDone: (r) => setOpenId(r.id) })
    const logHours = (entry, projectId = '') => {
        const mine = data.projects.filter((p) => p.status === 'active')
        ask({
            title: entry ? 'Change these hours' : 'Log hours', label: 'Save the hours', path: 'time/save',
            first: { submit: true, entries: [entry ? { ...entry, billable: entry.billable === false ? 'no' : 'yes' } : { projectId: projectId || (mine.length === 1 ? mine[0]._id : ''), taskId: '', day: data.today, hours: '', billable: 'yes', note: '' }] },
            body: (f) => ({ submit: f.submit, entries: f.entries.map((e) => ({ projectId: e.projectId, taskId: e.taskId, day: e.day, hours: e.hours, note: e.note, billable: e.billable !== 'no' })) }),
            fields: [
                {
                    name: 'entries', label: 'Hours', kind: 'lines', one: 'day', add: 'Add another day or task', fixed: !!entry, first: { day: data.today, billable: 'yes', projectId: mine.length === 1 ? mine[0]._id : '' },
                    hint: 'Hours for the same day, project and task replace what was there. Enter 0 to clear them.',
                    cols: [
                        { name: 'projectId', label: 'Project', kind: 'select', need: true, options: choices(mine, (p) => `${p.name} (${p.projectNo})`), also: () => ({ taskId: '' }) },
                        { name: 'taskId', label: 'Task', kind: 'select', blank: 'Work on the project', of: (l) => ({ options: choices(data.tasks.filter((t) => t.projectId === l.projectId && (t.status === 'open' || t._id === l.taskId)), (t) => t.name) }) },
                        { name: 'day', label: 'Day', kind: 'date', need: true, max: data.today }, { name: 'hours', label: 'Hours', kind: 'number', need: true, max: 24 },
                        { name: 'billable', label: 'Billable', kind: 'select', blank: false, options: [['yes', 'Yes'], ['no', 'No']] }, { name: 'note', label: 'What was done', long: 300 },
                    ],
                },
                { name: 'submit', kind: 'tick', label: 'Send for approval now', hint: 'Untick to keep them and send the week later.' },
            ],
        })
    }
    const drafts = (data?.mine || []).filter((e) => ['draft', 'rejected'].includes(e.status))
    const sendDrafts = () => send('time/save', { submit: true, entries: drafts.map((e) => ({ projectId: e.projectId, taskId: e.taskId, day: e.day, hours: e.hours, note: e.note, billable: e.billable })) })
    const decide = (rows, to) => (to === 'approved' ? send('time/decide', { ids: rows.map((e) => e._id), to }) : ask({ title: to === 'rejected' ? 'Send these hours back' : 'Open these hours again', path: 'time/decide', fixed: { ids: rows.map((e) => e._id), to }, label: to === 'rejected' ? 'Send them back' : 'Open them again', wide: false, danger: to === 'rejected', intro: `${rows.map((e) => `${e.employeeName}, ${qty(e.hours)} hours on ${e.day}`).slice(0, 5).join('; ')}.`, body: (f) => ({ note: f.reason }), fields: [whyField('Why, for the person to read')] }))
    const writeCard = (was) => ask({ title: was ? `Change ${was.name}` : 'New rate card', label: 'Save the card', path: 'cards/save', fixed: was ? { id: was._id } : {}, first: was ? { name: was.name, rate: was.rate, lines: was.lines } : { lines: [{}] }, fields: [{ name: 'name', label: 'Name', need: true, long: 60 }, { name: 'rate', label: 'Usual rate an hour', kind: 'number', hint: 'For anyone whose role is not listed.' }, { name: 'lines', label: 'Rates by role', kind: 'lines', one: 'role', add: 'Add a role', cols: [{ name: 'role', label: 'Role', long: 60, need: true }, { name: 'rate', label: 'Rate an hour', kind: 'number', need: true }] }] })
    const writeSettings = () => ask({ title: 'Project settings', label: 'Save the settings', path: 'settings/save', first: { ...data.settings }, fields: [{ name: 'hoursPerDay', label: 'Working hours in a day', kind: 'number', need: true, max: 24, hint: 'Used for how busy each person was.' }, { name: 'hoursPerMonth', label: 'Working hours in a month', kind: 'number', need: true, max: 744, hint: 'Pay divided by this is what an hour costs.' }, { name: 'needsApproval', kind: 'tick', label: 'Hours need approval', hint: 'Untick to count hours as soon as they are sent.' }] })
    const writeTask = (p, t) => ask({ title: t ? `Change ${t.name}` : `New task on ${p.name}`, label: 'Save the task', path: 'tasks/save', fixed: t ? { id: t._id } : { projectId: p._id }, first: t ? { name: t.name, assignedTo: t.assignedTo, dueDay: t.dueDay, plannedHours: t.plannedHours || '', status: t.status } : { status: 'open' }, fields: [{ name: 'name', label: 'Task', need: true }, { name: 'assignedTo', label: 'Done by', kind: 'select', blank: 'Anyone on the project', options: [...new Map([[p.managerId, p.managerName], ...p.members.map((m) => [m.employeeId, m.name])]).entries()].map(([id, name]) => [id, nameAndId(name, id)]) }, { name: 'dueDay', label: 'Due', kind: 'date' }, { name: 'plannedHours', label: 'Hours planned', kind: 'number' }, t ? { name: 'status', label: 'State', kind: 'select', blank: false, options: Object.entries(TASK).map(([k, [w]]) => [k, w]) } : null] })
    const bill = async (p, m) => {
        const common = [{ name: 'day', label: 'Invoice date', kind: 'date', need: true, max: data.today }, { name: 'dueDays', label: 'Days to pay', kind: 'number', hint: 'Empty follows the client’s terms.' }, { name: 'taxPercent', label: 'Tax, percent', kind: 'number', max: 100 }]
        const first = { day: data.today, dueDays: '', taxPercent: '' }
        if (p.billing === 'fixed') { ask({ title: `Bill ${p.name}`, label: 'Post the invoice', path: 'bills/make', fixed: { id: p._id }, first, intro: `${naira(p.fixedFee - (p.feeBilled || 0))} of the ${naira(p.fixedFee)} fee is left to bill.`, fields: [{ name: 'amount', label: 'Amount to bill', kind: 'number', need: true, max: Math.round((p.fixedFee - (p.feeBilled || 0)) * 100) / 100 }, ...common, { name: 'words', label: 'Line on the invoice', wide: true, long: 200 }] }); return }
        if (p.billing === 'milestones') { ask({ title: `Bill ${m.name}`, label: 'Post the invoice', path: 'bills/make', fixed: { id: p._id, milestoneId: m.id }, first, intro: `${naira(m.amount)} to ${p.customerName}.`, fields: common }); return }
        const look = await page.ask('bills/preview', { id: p._id, upTo: data.today })
        if (!look.ok) { page.say(look.mess, 'error'); return }
        if (!look.lines.length) { page.say(look.zero ? `${look.zero} approved entries have no rate. Set a rate card, open them again and approve them.` : 'There are no approved hours left to bill.', 'error'); return }
        ask({
            title: `Bill the hours of ${p.name}`, label: 'Post the invoice', path: 'bills/make', fixed: { id: p._id, upTo: data.today, total: look.total }, first, intro: `${naira(look.total)} to ${p.customerName}, for approved hours up to today. Once posted, these hours cannot be billed again.${look.zero ? ` ${look.zero} approved entries have no rate and are left out.` : ''}`,
            fields: [...common, { name: 'lines', kind: 'node', node: <Section title='What goes on it' heads={['Line', ['Hours'], ['Rate'], ['Amount']]} rows={look.lines.map((l, i) => ({ key: i, cells: [l.description, [qty(l.quantity)], [naira(l.unitPrice)], [naira(l.quantity * l.unitPrice)]] }))} /> }],
        })
    }

    const waiting = (data?.waiting || []).filter((e) => e.status === 'submitted')
    const entryState = (e) => <Sub under={e.decisionNote}>{stateTag(TIME, e.status)}{e.billId ? <> <Tag tone='info'>Billed</Tag></> : null}</Sub>
    const tabs = (d) => [
        {
            key: 'projects', label: 'Projects', rows: d.projects, search: ['name', 'projectNo', 'customerName', 'managerName'], show: [['', 'Not closed'], ['late', 'With a late milestone'], ['closed', 'Closed'], ['all', 'Every project']],
            match: (p, show) => (show === 'all' || (show === 'closed' ? p.status === 'closed' : p.status !== 'closed')) && (show !== 'late' || d.late.some((l) => l.projectId === p._id)),
            heads: ['Project', 'Client', 'Manager', 'Dates', 'Milestones', ...(may.money ? [['To bill']] : []), 'State'],
            cells: (p) => { const late = d.late.filter((l) => l.projectId === p._id).length; const ms = p.milestones || []; return [projectButton(p._id, p.projectNo, p.name), p.customerName || '-', p.managerName, `${p.startDay} to ${p.endDay || 'no end set'}`, ms.length ? <span>{`${ms.filter((m) => m.doneDay).length} of ${ms.length} done`}{late ? <> <Tag tone='bad'>{`${late} late`}</Tag></> : null}</span> : '-', ...(may.money ? [[p.unbilled ? naira(p.unbilled) : '-']] : []), stateTag(STATE, p.status)] },
            nothing: 'You see the projects you work on or manage.', actions: may.manage ? <Button variant='primary' onClick={() => writeProject()}><IoAdd /> New project</Button> : null,
        },
        may.log ? {
            key: 'mine', label: `My hours${drafts.length ? ` (${drafts.length} not sent)` : ''}`, name: 'My hours', rows: d.mine, search: ['projectNo', 'note', 'day'], show: [['', 'Every entry'], ...Object.entries(TIME).map(([k, [w]]) => [k, w])], match: (e, show) => !show || e.status === show,
            heads: ['Day', 'Project', 'Task', ['Hours'], 'Billable', 'What was done', 'State', ''],
            cells: (e) => [e.day, projectButton(e.projectId, e.projectNo), taskName(e.taskId) || '-', [qty(e.hours)], e.billable ? 'Yes' : 'No', e.note || '-', entryState(e), ['draft', 'rejected'].includes(e.status) ? <Button small onClick={() => logHours(e)}>Change</Button> : e.status === 'submitted' ? <Button small variant='quiet' disabled={!!busy} onClick={() => send('time/recall', { ids: [e._id] })}>Take back</Button> : ''],
            nothing: 'Hours you log in the last 100 days show here.',
            actions: <>{drafts.length ? <Button disabled={!!busy} onClick={sendDrafts}>{`Send ${drafts.length} for approval`}</Button> : null}<Button variant='primary' onClick={() => logHours()}><IoAdd /> Log hours</Button></>,
        } : null,
        may.approve ? {
            key: 'approve', label: `Hours to approve${waiting.length ? ` (${waiting.length})` : ''}`, name: 'Hours to approve', rows: d.waiting, search: ['employeeName', 'projectNo', 'note', 'day'], show: [['', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Sent back']], match: (e, show) => e.status === (show || 'submitted'),
            heads: ['Day', 'Person', 'Project', 'Task', ['Hours'], 'Billable', 'What was done', 'State', ''],
            cells: (e) => [e.day, nameAndId(e.employeeName, e.employeeId), projectButton(e.projectId, e.projectNo), taskName(e.taskId) || '-', [qty(e.hours)], e.billable ? 'Yes' : 'No', e.note || '-', entryState(e), e.status === 'submitted' ? <span className='mp-buttons'><Button small disabled={!!busy} onClick={() => decide([e], 'approved')}>Approve</Button><Button small variant='quiet' onClick={() => decide([e], 'rejected')}>Send back</Button></span> : e.status === 'approved' && !e.billId ? <Button small variant='quiet' onClick={() => decide([e], 'reopened')}>Open again</Button> : ''],
            nothing: 'Hours sent on the projects you approve show here.',
            actions: waiting.length > 1 ? <Button variant='primary' onClick={() => ask({ title: 'Approve hours', label: 'Approve the chosen hours', path: 'time/decide', fixed: { to: 'approved' }, first: { ids: waiting.map((e) => e._id) }, body: ({ ids }) => ({ ids }), fields: [{ name: 'ids', label: 'Hours', kind: 'many', options: waiting.map((e) => [e._id, `${e.day}, ${e.employeeName}, ${e.projectNo}, ${qty(e.hours)} hours${e.note ? `, ${e.note}` : ''}`]) }], check: (f) => (f.ids.length ? '' : 'Choose at least one.') })}>Approve several</Button> : null,
        } : null,
        may.money ? { key: 'bills', label: 'Invoices', rows: d.bills, search: ['invoiceNo', 'projectNo', 'customerName', 'billNo'], heads: ['Invoice', 'Project', 'Client', 'For', 'Made', ['Amount']], cells: (b) => [link('business-partners', { doc: b.invoiceNo }, b.invoiceNo), projectButton(b.projectId, b.projectNo), b.customerName, b.kind === 'time' ? `${qty(b.hours)} hours up to ${b.upTo}` : b.kind === 'milestone' ? b.milestone : 'Fixed fee', <Sub under={who(b.createdBy)}>{timeOf(b.createdAt)}</Sub>, [naira(b.total)]], nothing: 'Open a project and press Bill it.' } : null,
        may.manage || may.money ? { key: 'cards', label: 'Rate cards', rows: d.cards, search: ['name'], heads: ['Card', ['Usual rate'], 'By role', 'Changed'], cells: (c) => [may.manage ? <Open onClick={() => writeCard(c)}>{c.name}</Open> : c.name, [naira(c.rate)], (c.lines || []).map((l) => `${l.role} ${naira(l.rate)}`).join(', ') || '-', <Sub under={who(c.updatedBy)}>{timeOf(c.updatedAt)}</Sub>], nothing: 'A rate card sets what an hour of each role is billed at.', actions: may.manage ? <><Button onClick={writeSettings}>Settings</Button><Button variant='primary' onClick={() => writeCard()}><IoAdd /> New rate card</Button></> : null } : null,
        may.money || may.approve || may.manage ? { key: 'reports', label: 'Reports', body: <Reports page={page} kinds={reports} /> } : null,
    ]
    const openCell = (r) => projectButton(r.id || r.projectId, r.projectNo, r.name && r.projectName === undefined ? r.name : r.projectName)
    const reports = {
        profit: { name: 'Project profit', only: (a) => a.money, undated: true, note: 'From the start of each project. Time is approved hours at what each person costs', rows: (a) => (a.profit || []).map((p) => ({ ...p, expected: expected.costLine(data.projects.find((x) => x._id === p.id)?.costLineId) })), totals: ['billed', 'time', 'expenses', 'materials', 'expected', 'cost', 'profit', 'unbilled'], columns: [['Number', 'projectNo', '', openCell], ['Project', 'name'], ['Client', 'customerName'], ['State', 'status'], ['Billed', 'billed', 'money'], ['Hours', 'hours', 'num'], ['Time', 'time', 'money'], ['Expenses', 'expenses', 'money'], ['Materials', 'materials', 'money'], ...(expected.show ? [[EXPECTED_LABEL, 'expected', 'money']] : []), ['Cost', 'cost', 'money'], ['Profit', 'profit', 'money'], ['Margin', 'margin', 'percent'], ['Not billed yet', 'unbilled', 'money']], nothing: 'No project yet.' },
        people: { name: 'How busy people were', note: (a) => `A full person has ${qty(a.capacity)} hours in these dates`, rows: (a) => a.people, totals: ['hours', 'billable'], columns: (a) => [['Person', 'name', '', (r) => nameAndId(r.name, r.id)], ['Hours', 'hours', 'num'], ['Billable hours', 'billable', 'num'], ['Busy', 'used', 'percent'], ['Billable share', 'share', 'percent'], ...(a.money ? [['Worth at rates', 'value', 'money']] : [])], nothing: 'No approved hours in these dates.' },
        wip: { name: 'Work not billed yet', only: (a) => a.money, undated: true, note: 'Approved billable hours with no invoice', rows: (a) => a.wip, totals: ['hours', 'value'], columns: [['Number', 'projectNo', '', openCell], ['Project', 'projectName'], ['Day', 'day'], ['Person', 'name'], ['Hours', 'hours', 'num'], ['Rate', 'rate', 'money'], ['Amount', 'value', 'money']], nothing: 'Everything approved is billed.' },
        late: { name: 'Late milestones', undated: true, rows: (a) => a.late, columns: [['Number', 'projectNo', '', openCell], ['Project', 'projectName'], ['Milestone', 'name'], ['Manager', 'managerName'], ['Due', 'dueDay'], ['Days late', 'days', 'num']], nothing: 'No milestone is late.' },
    }

    const tasks = project ? data.tasks.filter((t) => t.projectId === project._id) : []
    const canBill = project && may.bill && project.status !== 'proposed' && (project.billing === 'time' ? project.unbilled > 0 : project.billing === 'fixed' ? project.fixedFee - (project.feeBilled || 0) > 0.005 : false)
    return (
        <ModuleTabs page={page} title='Projects and timesheets' description='Projects with their people, tasks and milestones, the hours spent on them, and what is billed.' tabs={tabs} first='projects' from={from} back={back}>
            {project ? (
                <Panel title={`${project.name} (${project.projectNo})`} subtitle={`${project.customerName || 'No client'}, managed by ${project.managerName}`} onClose={() => setOpenId('')} actions={<>
                    {may.manage ? nextStates(project.status).map((to) => <Button key={to} variant={to === 'closed' ? 'danger' : 'secondary'} className={to === 'closed' ? 'ux-push' : ''} onClick={() => ask(statusForm(project, to, 'status'))}>{project.status === 'closed' ? 'Open again' : STATE_WORDS[to]}</Button>) : null}
                    {may.manage && project.status !== 'closed' ? <Button onClick={() => writeProject(project)}>Change</Button> : null}
                    {may.log && project.status === 'active' ? <Button onClick={() => logHours(null, project._id)}>Log hours</Button> : null}
                    {canBill ? <Button variant='primary' disabled={!!busy} onClick={() => bill(project)}>Bill it</Button> : null}
                </>}>
                    <Facts rows={[['State', stateTag(STATE, project.status)], ['Client', project.customerName], ['Dates', `${project.startDay} to ${project.endDay || 'no end set'}`], ['Billing', BILLING.find(([k]) => k === project.billing)?.[1]], ['Rate card', project.rateCardName], ['Fee agreed', project.fixedFee ? naira(project.fixedFee) : ''], ['Fee billed', project.fixedFee ? naira(project.feeBilled) : ''], ['Approved hours to bill', may.money && project.unbilled ? `${qty(project.unbilledHours)} hours, ${naira(project.unbilled)}` : ''], ['Budget', project.budgetNo ? link('budgets', { budget: project.budgetNo }, project.budgetNo) : ''], ['Notes', project.notes]]} />
                    <Section title='People' heads={['Person', 'Role', ...(may.money ? [['Own rate']] : [])]} rows={project.members.map((m) => ({ key: m.employeeId, cells: [nameAndId(m.name, m.employeeId), m.role || '-', ...(may.money ? [[m.rate ? naira(m.rate) : 'From the card']] : [])] }))}>{project.members.length ? null : <p className='ux-note'>Nobody is on it yet.</p>}</Section>
                    <Section title='Milestones' heads={['Milestone', 'Due', 'Done', ...(may.money ? [['Amount']] : []), '']} rows={(project.milestones || []).map((m) => ({ key: m.id, cells: [m.name, <span>{m.dueDay || '-'}{!m.doneDay && m.dueDay && m.dueDay < data.today ? <> <Tag tone='bad'>Late</Tag></> : null}</span>, m.doneDay || 'Not yet', ...(may.money ? [[m.amount ? naira(m.amount) : '-']] : []), <span className='mp-buttons'>{m.billId ? link('business-partners', { doc: m.invoiceNo }, m.invoiceNo || 'Billed') : null}{may.manage && project.status !== 'closed' && !m.billId ? <Button small variant='quiet' disabled={!!busy} onClick={() => (m.doneDay ? send('milestone', { id: project._id, milestoneId: m.id, done: false }) : ask({ title: `${m.name} is done`, path: 'milestone', fixed: { id: project._id, milestoneId: m.id, done: true }, wide: false, first: { day: data.today }, fields: [{ name: 'day', label: 'Done on', kind: 'date', need: true, max: data.today }] }))}>{m.doneDay ? 'Not done after all' : 'Mark done'}</Button> : null}{may.bill && project.billing === 'milestones' && m.doneDay && !m.billId && m.amount ? <Button small onClick={() => bill(project, m)}>Bill it</Button> : null}</span>] }))}>{project.milestones?.length ? null : <p className='ux-note'>None set.</p>}</Section>
                    <Section title='Tasks' heads={['Task', 'Done by', 'Due', ['Hours planned'], 'State']} rows={tasks.map((t) => ({ key: t._id, cells: [may.manage && project.status !== 'closed' ? <Open onClick={() => writeTask(project, t)}>{t.name}</Open> : t.name, t.assignedName || 'Anyone', <span>{t.dueDay || '-'}{t.status === 'open' && t.dueDay && t.dueDay < data.today ? <> <Tag tone='bad'>Late</Tag></> : null}</span>, [t.plannedHours ? qty(t.plannedHours) : '-'], stateTag(TASK, t.status)] }))}>{may.manage && project.status !== 'closed' ? <div><Button small onClick={() => writeTask(project)}><IoAdd /> Add a task</Button></div> : tasks.length ? null : <p className='ux-note'>None yet.</p>}</Section>
                    <History steps={project.history} who={who} />
                </Panel>
            ) : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(Projects)
