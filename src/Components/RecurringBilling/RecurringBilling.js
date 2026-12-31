import { useContext, useEffect, useMemo, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoMailOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, PickMany, SearchBox, SectionHead, SlideOver, Stat, Switch, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, has, History, naira, nameAndId, Problem, timeOf, useModulePage } from '../Shared/modulePage'
import { countOf } from '../Inventory/inventoryFields'
import { accountsIn } from '../BusinessPartners/partnerFields'
import { statementPdf } from '../../utils/statementPdf'
import ScheduleForm, { CYCLES } from './ScheduleForm'

/**
 * Recurring billing: schedules that raise the same invoices every period,
 * customer statements, and reminders for late invoices. The server works out
 * every amount and who may do what (wageserver RecurringBilling).
 */
const STATE = { active: ['Billing', 'good'], paused: ['Paused', 'warn'], ended: ['Ended', ''] }
const period = (p) => (p ? `${p.name ? `${p.name}, ` : ''}${p.start} to ${p.end}` : '-')
const AGES = [['Not due yet', 'notDue'], ['1 to 30 days late', 'days1to30'], ['31 to 60 days late', 'days31to60'], ['61 to 90 days late', 'days61to90'], ['Over 90 days late', 'over90']]

const RecurringBilling = () => {
    const { chartOfAccounts } = useContext(ContextProvider)
    const page = useModulePage('recurringBilling', 'Recurring billing')
    const { data, failed, busy, load, ask, send, say, who, link, companyInfo } = page
    const { asked, from: cameFrom, back } = useAskedFor('schedule')
    const [tab, setTab] = useKept('tab', 'schedules')
    const [words, setWords] = useKept('words', '')
    const [openId, setOpenId] = useKept('open', '')
    const [span, setSpan] = useKept('span', null)
    const [customerId, setCustomerId] = useKept('customer', '')
    const [editing, setEditing] = useState(null)
    const [preview, setPreview] = useState(null)
    const [statement, setStatement] = useState(null)
    const [many, setMany] = useState([])
    const [settings, setSettings] = useState(null)
    const [question, setQuestion] = useState(null)
    const [problem, setProblem] = useState('')
    const accounts = useMemo(() => accountsIn(chartOfAccounts, ['Revenue']), [chartOfAccounts])

    const may = data?.may || {}
    const schedule = data?.schedules?.find((s) => s._id === openId)
    const customer = data?.customers?.find((c) => c._id === customerId)
    const dates = span || data?.lastMonth || { from: '', to: '' }

    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { if (data) setSettings({ ...data.settings, days: (data.settings.reminderDays || []).join(', ') }) }, [data?.settings])
    useEffect(() => { if (asked && data) { const found = data.schedules.find((s) => s.scheduleNo === asked); if (found) { setTab('schedules'); setOpenId(found._id) } } }, [asked, !!data])
    const loadPreview = async (id) => {
        setPreview(null)
        const resp = await ask('schedules/preview', { id })
        setPreview({ ...resp, id })
    }
    useEffect(() => { if (schedule) loadPreview(schedule._id); else setPreview(null) }, [schedule?._id, schedule?.updatedAt, schedule?.lastRunAt])
    const loadStatement = async () => {
        if (!customerId || !dates.from) return
        setStatement(null)
        const resp = await ask('statements/get', { customerId, ...dates })
        setStatement(resp.ok ? resp.statement : { failed: resp.mess })
    }
    useEffect(() => { if (tab === 'statements' && data) loadStatement() }, [tab, customerId, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */

    const invoiceLink = (no) => link('business-partners', { doc: no }, no)
    const customerLink = (id, name, no) => link('business-partners', { customer: id }, nameAndId(name, no))
    const numberOf = useMemo(() => new Map((data?.customers || []).map((c) => [c._id, c.customerNo])), [data?.customers])
    const answer = async () => {
        const resp = await send(question.path, { ...question.body, ...(question.reason !== undefined ? { reason: question.reason } : {}) }, { quiet: true })
        if (!resp.ok) { setProblem(resp.mess); return }
        setQuestion(null)
        if (question.after) question.after()
    }
    const askFirst = (q) => { setProblem(''); setQuestion(q) }
    const pdf = async () => { if (await statementPdf(statement, companyInfo) !== false) say('Statement downloaded.') }

    const schedules = (data?.schedules || []).filter((s) => has({ ...s, who: s.members.map((m) => m.name).join(' ') }, words, ['scheduleNo', 'name', 'who']))
    const overdue = (data?.overdue || []).filter((i) => has(i, words, ['invoiceNo', 'customerName']))
    const log = (data?.log || []).filter((l) => has(l, words, ['customerName', 'to', 'invoiceNo']))
    const due = (data?.schedules || []).reduce((n, s) => n + s.due, 0)

    return (
        <main className='ux mp'>
            <SectionHead
                title='Recurring billing'
                description='Rent, fees and subscriptions invoiced every period, customer statements, and reminders for late invoices.'
                actions={<>
                    {cameFrom ? <Button onClick={back}><IoArrowBack /> Back to {cameFrom}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {may.manage ? <Button variant='primary' onClick={() => setEditing({})}><IoAdd /> New schedule</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading recurring billing' rows={5} /></Card> : null}
            {data ? (
                <Tabs label='What to show' value={tab} onChange={setTab} items={[
                    { key: 'schedules', label: due ? `Schedules (${due} due)` : 'Schedules' }, { key: 'late', label: `Late invoices (${data.overdue.length})` }, { key: 'statements', label: 'Statements' },
                    { key: 'sent', label: 'Emails sent' }, ...(may.manage ? [{ key: 'settings', label: 'Reminders and statements' }] : []),
                ]} />
            ) : null}
            {data && ['schedules', 'late', 'sent'].includes(tab) ? <div className='ux-toolbar'><SearchBox label={tab === 'schedules' ? 'Search by number, name or customer' : 'Search by customer or invoice'} value={words} onChange={(e) => setWords(e.target.value)} /></div> : null}

            {data && tab === 'schedules' ? (
                <Card flush title='Billing schedules' description={data.automatic ? 'Open one to see what it bills next, who is on it and what it has billed.' : 'Open one to see what it bills next. Automatic billing runs on the hosted service only, so press Bill now here.'}>
                    {schedules.length ? (
                        <Paged rows={schedules} label='schedules' keepAs='schedules' resetKey={words}>{(rows) => (
                            <table className='ux-table'>
                                <thead><tr><th>Number</th><th>Name</th><th>How often</th><th className='is-num'>Customers</th><th className='is-num'>Each, for a whole period</th><th>Next period</th><th>Invoice day</th><th>How it bills</th><th>State</th></tr></thead>
                                <tbody>{rows.map((s) => (
                                    <tr key={s._id} className={asked === s.scheduleNo ? 'mp-asked' : ''}>
                                        <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpenId(s._id)}>{s.scheduleNo}</button></td>
                                        <td>{s.name}</td><td>{CYCLES[s.cycle]}</td><td className='is-num'>{s.members.length}</td><td className='is-num'>{naira(s.each)}</td>
                                        <td>{period(s.next)}</td><td>{s.next?.billDay || '-'}</td><td>{s.autoRun ? 'Automatically' : 'When you press Bill now'}</td>
                                        <td><Tag tone={STATE[s.status]?.[1]}>{STATE[s.status]?.[0]}</Tag>{s.due ? <small className='mp-sub'>{`${s.due} due now`}</small> : null}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title={words ? 'Nothing matches' : 'No schedules yet'}>{words ? 'Try another word.' : 'Set up rent, fees or a subscription once, and invoice it every period.'}</Empty>}
                </Card>
            ) : null}

            {data && tab === 'late' ? (
                <Card flush title='Invoices past their due day' description={data.settings.remindersOn ? `Reminders go out by themselves ${data.settings.reminderDays.join(', ')} days after the due day.` : 'Automatic reminders are off. A reminder can be sent by hand here.'}>
                    {overdue.length ? (
                        <Paged rows={overdue} label='late invoices' keepAs='late' resetKey={words}>{(rows) => (
                            <table className='ux-table'>
                                <thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th className='is-num'>Days late</th><th className='is-num'>Total</th><th className='is-num'>Left to pay</th>{may.run ? <th>Reminder</th> : null}</tr></thead>
                                <tbody>{rows.map((i) => (
                                    <tr key={i.invoiceNo}>
                                        <td>{invoiceLink(i.invoiceNo)}</td><td>{customerLink(i.customerId, i.customerName, numberOf.get(i.customerId))}</td><td>{i.dueDate}</td><td className='is-num'>{i.daysLate}</td><td className='is-num'>{naira(i.total)}</td><td className='is-num'>{naira(i.left)}</td>
                                        {may.run ? <td><Button small disabled={!!busy} onClick={() => askFirst({ title: `Send a reminder for ${i.invoiceNo}?`, path: 'reminders/send', body: { invoiceNo: i.invoiceNo }, button: 'Send reminder', words: `${i.customerName} gets an email saying ${naira(i.left)} has been due since ${i.dueDate}.` })}><IoMailOutline /> Send a reminder</Button></td> : null}
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title={words ? 'Nothing matches' : 'Nothing is late'}>{words ? 'Try another word.' : 'Every invoice is paid or not due yet.'}</Empty>}
                </Card>
            ) : null}

            {data && tab === 'statements' ? (
                <>
                    <Card title='A customer’s statement'>
                        <form className='ux-grid' onSubmit={(e) => { e.preventDefault(); loadStatement() }}>
                            <Field label='Customer'><select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value=''>Choose a customer</option>{data.customers.map((c) => <option key={c._id} value={c._id}>{nameAndId(c.name, c.customerNo)}</option>)}</select></Field>
                            <Field label='From'><input type='date' value={dates.from} onChange={(e) => setSpan({ ...dates, from: e.target.value })} /></Field>
                            <Field label='To'><input type='date' value={dates.to} onChange={(e) => setSpan({ ...dates, to: e.target.value })} /></Field>
                            <div className='mp-buttons'>
                                <Button type='submit' disabled={!customerId}>Show these dates</Button>
                                <Button disabled={!statement || !!statement.failed} onClick={pdf}><IoDownloadOutline /> PDF</Button>
                                {may.run ? <Button variant='primary' disabled={!statement || !!statement.failed || !!busy} onClick={() => askFirst({ title: `Email the statement to ${customer?.name}?`, path: 'statements/send', body: { customerIds: [customerId], from: statement.from, to: statement.to }, button: 'Send statement', words: customer?.email ? `It goes to ${customer.email}, for ${statement.from} to ${statement.to}.` : 'This customer has no email address. Add one under Customers and Vendors first.' })}><IoMailOutline /> Email it</Button> : null}
                            </div>
                        </form>
                        {customer && may.manage ? <Switch label='Automatic reminders and statements' hint={`Off means ${customer.name} is only emailed when someone presses send.`} checked={!customer.noReminders} disabled={!!busy} onChange={(e) => send('customers/reminders', { customerId, off: !e.target.checked })} /> : null}
                    </Card>
                    {customerId && !statement ? <Card><Loading label='Working out the statement' rows={4} /></Card> : null}
                    {statement?.failed ? <LoadFailed onRetry={loadStatement}>{statement.failed}</LoadFailed> : null}
                    {statement && !statement.failed ? (
                        <>
                            <div className='ux-stats'><Stat label='Opening balance' value={naira(statement.opening)} /><Stat label='Invoiced' value={naira(statement.charged)} /><Stat label='Paid and credited' value={naira(statement.paid)} /><Stat label='Closing balance' value={naira(statement.closing)} /></div>
                            <Card flush title={`${statement.from} to ${statement.to}`}>
                                {statement.rows.length ? (
                                    <Paged rows={statement.rows} label='entries' resetKey={`${customerId}${statement.from}`}>{(rows) => (
                                        <table className='ux-table'>
                                            <thead><tr><th>Date</th><th>Document</th><th>What</th><th>Due</th><th className='is-num'>Charged</th><th className='is-num'>Paid</th><th className='is-num'>Balance</th></tr></thead>
                                            <tbody>{rows.map((r, i) => <tr key={`${r.documentNo}-${i}`}><td>{r.date}</td><td>{invoiceLink(r.documentNo)}</td><td>{r.what}<small className='mp-sub'>{r.detail}</small></td><td>{r.dueDate || '-'}</td><td className='is-num'>{r.charged ? naira(r.charged) : '-'}</td><td className='is-num'>{r.paid ? naira(r.paid) : '-'}</td><td className='is-num'>{naira(r.balance)}</td></tr>)}</tbody>
                                        </table>
                                    )}</Paged>
                                ) : <Empty title='Nothing in these dates'>The opening balance is also the closing one.</Empty>}
                            </Card>
                            <Card title='How long it has been owed'><Facts rows={[...AGES.map(([label, key]) => [label, naira(statement.ageing[key])]), statement.credit ? ['Paid in advance', naira(statement.credit)] : ['', '']]} /></Card>
                            {statement.fleet.length ? (
                                <Card flush title='Vehicles' description={`${naira(statement.fleetTotal)} charged by this customer’s vehicles at the forecourt.`}>
                                    <Paged rows={statement.fleet} label='fill-ups'>{(rows) => (
                                        <table className='ux-table'><thead><tr><th>Date</th><th>Vehicle</th><th>Driver</th><th>Order</th><th>Folio</th><th className='is-num'>Amount</th></tr></thead>
                                            <tbody>{rows.map((f, i) => <tr key={`${f.orderNumber}-${i}`}><td>{f.day}</td><td>{f.plate}</td><td>{f.driver || '-'}</td><td>{link('pos', { openGlSource: `Orders:${f.orderNumber}` }, f.orderNumber)}</td><td>{link('folios', { folio: f.folioNo }, f.folioNo)}</td><td className='is-num'>{naira(f.amount)}</td></tr>)}</tbody></table>
                                    )}</Paged>
                                </Card>
                            ) : null}
                        </>
                    ) : null}
                    {may.run ? (
                        <Card title='Email several statements' description='The same dates as above. Customers with no email address are left out and named.' footer={<Button disabled={!many.length || !!busy} onClick={() => askFirst({ title: `Email ${many.length} ${many.length === 1 ? 'statement' : 'statements'}?`, path: 'statements/send', body: { customerIds: many, ...dates }, button: 'Send them', words: `Each customer gets their own statement for ${dates.from} to ${dates.to}. Up to 100 at a time.`, after: () => setMany([]) })}><IoMailOutline /> Email statements</Button>}>
                            <PickMany label='Customers' all='Choose customers' options={data.customers.filter((c) => c.email && c.status !== 'inactive').map((c) => [c._id, nameAndId(c.name, c.customerNo)])} value={many} onChange={(ids) => setMany(ids.slice(0, 100))} />
                        </Card>
                    ) : null}
                </>
            ) : null}

            {data && tab === 'sent' ? (
                <Card flush title='Statements and reminders sent'>
                    {log.length ? (
                        <Paged rows={log} label='emails' keepAs='sent' resetKey={words}>{(rows) => (
                            <table className='ux-table'>
                                <thead><tr><th>Sent</th><th>What</th><th>Customer</th><th>To</th><th>For</th><th className='is-num'>Amount</th><th>By</th><th>State</th></tr></thead>
                                <tbody>{rows.map((l) => <tr key={l._id}><td>{timeOf(l.at)}</td><td>{l.kind === 'statement' ? 'Statement' : 'Reminder'}</td><td>{customerLink(l.customerId, l.customerName, numberOf.get(l.customerId))}</td><td>{l.to}</td><td>{l.kind === 'statement' ? `${l.from} to ${l.until}` : <>{invoiceLink(l.invoiceNo)}<small className='mp-sub'>{`${l.step} days late`}</small></>}</td><td className='is-num'>{naira(l.amount)}</td><td>{l.by?.includes(' ') ? 'Sent automatically' : who(l.by)}</td><td><Tag tone={{ sent: 'good', failed: 'bad' }[l.status] || 'warn'}>{{ sent: 'Sent', failed: 'Not sent' }[l.status] || 'Sending'}</Tag></td></tr>)}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title={words ? 'Nothing matches' : 'Nothing sent yet'}>{words ? 'Try another word.' : 'Each statement and reminder is listed here with who it went to.'}</Empty>}
                </Card>
            ) : null}

            {data && tab === 'settings' && settings ? (
                <Card title='What is sent by itself' description='Emails go to the address on the customer. A customer can be left out under Statements.' footer={<Button variant='primary' disabled={!!busy} onClick={() => send('settings/save', { ...settings, reminderDays: String(settings.days).split(/[,\s]+/).filter(Boolean).map(Number) })}>{busy === 'settings/save' ? 'Saving...' : 'Save settings'}</Button>}>
                    <div className='mp-form'>
                        {data.automatic ? null : <Notice tone='warn' title='Nothing is sent from this copy'>Automatic billing, reminders and statements run on the hosted service only.</Notice>}
                        <Check label='Remind customers about late invoices' checked={!!settings.remindersOn} onChange={(e) => setSettings({ ...settings, remindersOn: e.target.checked })} />
                        <Field label='Days after the due day' hint='Up to 8, with commas between them. Debts already older than the last one are not reminded.'><input value={settings.days} disabled={!settings.remindersOn} onChange={(e) => setSettings({ ...settings, days: e.target.value })} /></Field>
                        <Check label='Email last month’s statement each month' note='Fleet accounts get theirs too, with every vehicle’s fill-ups.' checked={!!settings.statementsOn} onChange={(e) => setSettings({ ...settings, statementsOn: e.target.checked })} />
                        <div className='ux-grid'>
                            <Field label='Day of the month' hint='1 to 28.'><input type='number' min='1' max='28' disabled={!settings.statementsOn} value={settings.statementDay} onChange={(e) => setSettings({ ...settings, statementDay: e.target.value })} /></Field>
                            <Field label='Who gets one'><select disabled={!settings.statementsOn} value={settings.statementScope} onChange={(e) => setSettings({ ...settings, statementScope: e.target.value })}><option value='owing'>Customers who owe something</option><option value='moved'>Those, and anyone with an invoice or payment that month</option></select></Field>
                        </div>
                    </div>
                </Card>
            ) : null}

            {editing ? <ScheduleForm schedule={editing._id ? editing : null} data={data} accounts={accounts} page={page} onClose={() => setEditing(null)} onDone={(resp) => { setEditing(null); setTab('schedules'); setOpenId(resp.id) }} /> : null}

            {schedule && !editing ? (
                <SlideOver
                    title={`${schedule.name} (${schedule.scheduleNo})`} subtitle={`${CYCLES[schedule.cycle]}, ${schedule.members.length} ${schedule.members.length === 1 ? 'customer' : 'customers'}`} wide onClose={() => setOpenId('')}
                    footer={schedule.status === 'ended' ? null : <>
                        {may.manage ? <><Button variant='danger' className='ux-push' disabled={!!busy} onClick={() => askFirst({ title: `End ${schedule.scheduleNo}?`, path: 'schedules/status', body: { id: schedule._id, status: 'ended' }, reason: '', button: 'End it', words: 'It never bills again. Invoices it raised stay as they are.' })}>End</Button>
                            <Button disabled={!!busy} onClick={() => send('schedules/status', { id: schedule._id, status: schedule.status === 'paused' ? 'active' : 'paused' })}>{schedule.status === 'paused' ? 'Resume' : 'Pause'}</Button>
                            <Button disabled={!!busy} onClick={() => setEditing(schedule)}>Change</Button></> : null}
                        {may.run && schedule.status === 'active' ? <Button variant='primary' disabled={!!busy || !preview?.due} onClick={() => askFirst({ title: `Bill ${schedule.name} now?`, path: 'schedules/run', body: { id: schedule._id }, button: 'Bill now', words: `${countOf(preview.periods.reduce((n, p) => n + p.rows.filter((r) => !r.invoiceNo).length, 0), 'invoice', 'invoices')} for ${naira(preview.periods.reduce((n, p) => n + p.rows.filter((r) => !r.invoiceNo).reduce((s, r) => s + r.total, 0), 0))}, posted today. A posted invoice cannot be changed.`, after: () => loadPreview(schedule._id) })}>Bill now</Button> : null}
                    </>}
                >
                    <Facts rows={[
                        ['State', STATE[schedule.status][0]], ['Invoice goes out', schedule.billAt === 'end' ? 'After each period ends' : 'At the start of each period'], ['How it bills', schedule.autoRun ? 'Automatically' : 'When someone presses Bill now'],
                        ['Days to pay', schedule.dueDays === null ? 'Each customer’s own terms' : String(schedule.dueDays)], ['Last day', schedule.endDate], ['Part periods', schedule.prorate ? 'Only the days are charged' : 'Charged in full'], ['Notes', schedule.notes],
                    ]} />
                    <section className='mp-section'>
                        <h3 className='ux-section'>What it bills</h3>
                        <TableRoom><table className='ux-table'><thead><tr><th>For</th><th className='is-num'>Quantity</th><th className='is-num'>Price</th><th className='is-num'>Tax</th></tr></thead><tbody>{schedule.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className='is-num'>{l.quantity}</td><td className='is-num'>{naira(l.unitPrice)}</td><td className='is-num'>{l.taxPct ? `${l.taxPct}%` : '-'}</td></tr>)}</tbody></table></TableRoom>
                    </section>
                    <section className='mp-section'>
                        <h3 className='ux-section'>{preview?.due ? 'Due now' : 'Next period'}</h3>
                        {!preview ? <Loading label='Working out what is next' rows={3} /> : !preview.ok ? <LoadFailed onRetry={() => loadPreview(schedule._id)}>{preview.mess}</LoadFailed> : preview.periods.length ? preview.periods.map((p) => (
                            <div key={p.start}>
                                <p>{`${period(p)}, invoiced on ${p.billDay}, ${naira(p.total)}`}</p>
                                <TableRoom><table className='ux-table'><thead><tr><th>Customer</th><th>Days billed</th><th className='is-num'>Part</th><th className='is-num'>Amount</th><th>Invoice</th></tr></thead>
                                    <tbody>{p.rows.map((r) => <tr key={r.customerId}><td>{customerLink(r.customerId, r.name, r.customerNo)}</td><td>{`${r.from} to ${r.to}`}</td><td className='is-num'>{`${r.part}%`}</td><td className='is-num'>{naira(r.total)}</td><td>{r.invoiceNo ? invoiceLink(r.invoiceNo) : r.refused ? <span className='mp-sub'>{`Not billed: ${r.refused}`}</span> : '-'}</td></tr>)}</tbody></table></TableRoom>
                            </div>
                        )) : <p className='ux-note'>Nothing is left to bill on this schedule.</p>}
                    </section>
                    <section className='mp-section'>
                        <h3 className='ux-section'>Periods billed</h3>
                        {data.runs.some((r) => r.scheduleId === schedule._id) ? (
                            <Paged rows={data.runs.filter((r) => r.scheduleId === schedule._id).flatMap((r) => r.invoices.map((i) => ({ ...i, run: r })))} label='invoices'>{(rows) => (
                                <table className='ux-table'><thead><tr><th>Period</th><th>Invoice</th><th>Customer</th><th className='is-num'>Amount</th><th>Billed</th></tr></thead>
                                    <tbody>{rows.map((i) => <tr key={i.invoiceNo}><td>{`${i.run.term ? `${i.run.term}, ` : ''}${i.run.periodStart} to ${i.run.periodEnd}`}</td><td>{invoiceLink(i.invoiceNo)}</td><td>{nameAndId(i.name, numberOf.get(i.customerId))}</td><td className='is-num'>{naira(i.total)}</td><td>{`${timeOf(i.run.lastRunAt)}, ${i.run.lastRunBy?.includes(' ') ? 'automatically' : who(i.run.lastRunBy)}`}</td></tr>)}</tbody></table>
                            )}</Paged>
                        ) : <p className='ux-note'>It has not billed yet.</p>}
                    </section>
                    <History steps={schedule.history} who={who} />
                </SlideOver>
            ) : null}

            {question ? (
                <Dialog title={question.title} onClose={() => setQuestion(null)} onSubmit={answer} footer={<><Button onClick={() => setQuestion(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={!!busy || (question.reason !== undefined && !question.reason.trim())}>{busy ? 'Working...' : question.button}</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{question.words}</p>
                    {question.reason !== undefined ? <Field label='Why'><textarea rows={3} maxLength={300} value={question.reason} onChange={(e) => setQuestion({ ...question, reason: e.target.value })} /></Field> : null}
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(RecurringBilling)
