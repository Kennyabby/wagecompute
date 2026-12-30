import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, LoadFailed, Loading, Stat, TableRoom } from '../Shared/ui/kit'
import { RankBars } from '../DashView/charts'
import { shortMoney } from '../DashView/dashboardFigures'
import '../DashView/DashView.css'
import { Person, countOf, naira, showDay } from './hrmShared'

// The HRM dashboard (plan 7.8, U2). Every figure comes from one server route
// (UserModule/HRM/hrmDashboard.js) that already limits it to the caller's
// locations and rights; a part the caller may not see is missing from the
// answer, so its tile is left out here.

const AXIS = { fontSize: 12, fill: '#5d6c63' }
const GRID = '#e3e9e5'
const PAY = '#178a50'

const monthShort = (month) => {
    const [year, m] = String(month).split('-').map(Number)
    return new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
}
const monthLong = (month) => {
    const [year, m] = String(month).split('-').map(Number)
    return new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

const PayTip = ({ active, payload }) => {
    if (!active || !payload?.length) return null
    const row = payload[0].payload
    return (
        <div className='dash-tip'>
            <p>{monthLong(row.month)}</p>
            <div><i style={{ background: PAY }} aria-hidden='true' /><strong>{naira(row.net)}</strong><span>net pay</span></div>
            <div><span>{naira(row.gross)} gross, {countOf(row.people, 'person', 'people')}</span></div>
        </div>
    )
}

/** Net pay for each of the last six months: one series, so no legend. */
const PayChart = ({ months }) => {
    const [asTable, setAsTable] = useState(false)
    const any = months.some((row) => row.net)
    return (
        <Card title='Net pay by month' description='Approved payroll runs only.'
            actions={any ? <Button small onClick={() => setAsTable(!asTable)}>{asTable ? 'Show the chart' : 'Show as a table'}</Button> : null}>
            {!any ? <p className='ux-note'>No payroll run has been approved in the last six months.</p> : asTable ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Month</th><th className='is-number'>People</th><th className='is-number'>Gross</th><th className='is-number'>Net pay</th></tr></thead>
                        <tbody>{months.map((row) => <tr key={row.month}><td>{monthLong(row.month)}</td><td className='is-number'>{row.people}</td><td className='is-number'>{naira(row.gross)}</td><td className='is-number'>{naira(row.net)}</td></tr>)}</tbody>
                    </table>
                </TableRoom>
            ) : (
                <div className='dash-chart is-short hrm-dash-chart' role='img' aria-label='Bar chart of net pay for each of the last six months. Show as a table gives the same figures.'>
                    <ResponsiveContainer width='100%' height='100%'>
                        <BarChart data={months} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                            <CartesianGrid vertical={false} stroke={GRID} />
                            <XAxis dataKey='month' tick={AXIS} tickFormatter={monthShort} tickLine={false} axisLine={{ stroke: GRID }} />
                            <YAxis width={58} tick={AXIS} tickFormatter={shortMoney} tickLine={false} axisLine={false} />
                            <Tooltip content={<PayTip />} cursor={{ fill: 'rgba(23, 56, 41, 0.05)' }} />
                            <Bar dataKey='net' name='Net pay' fill={PAY} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}
        </Card>
    )
}

const HrmDashboard = ({ ask, onOpen }) => {
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const fetchIt = () => {
        setFailed('')
        ask('hrm/dashboard/summary', {}).then((resp) => (resp.err || !resp.headcount ? setFailed(resp.mess || 'The dashboard could not be loaded.') : setData(resp)))
    }
    useEffect(fetchIt, []) // eslint-disable-line react-hooks/exhaustive-deps
    if (failed) return <Card><LoadFailed onRetry={fetchIt}>{failed}</LoadFailed></Card>
    if (!data) return <Card><Loading label='Working out the figures' rows={6} /></Card>
    const { headcount, attendance, leave, payroll, loans, recent } = data
    const lastPaid = payroll ? [...payroll.months].reverse().find((row) => row.net) : null
    return (
        <div className='hrm-dash'>
            <div className='ux-stats hrm-stats'>
                <Stat label='Staff' value={headcount.total.toLocaleString()} note={`${headcount.joined} joined, ${headcount.left} left this month`} onOpen={() => onOpen('employees')} openLabel='Open Employees' />
                <Stat label='Attendance' value={`${attendance.averageDays} days`} note={`Average for ${monthLong(attendance.month)}, ${attendance.waiting ? `${attendance.waiting} waiting for approval` : `${countOf(attendance.people, 'person', 'people')} counted`}`} tone={attendance.waiting ? 'warn' : ''} onOpen={() => onOpen('attendance')} openLabel='Open Attendance' />
                <Stat label='Leave' value={`${leave.onLeaveToday.length} away today`} note={leave.waiting ? `${countOf(leave.waiting, 'request', 'requests')} waiting` : 'No requests waiting'} tone={leave.waiting ? 'warn' : ''} onOpen={() => onOpen('leave')} openLabel='Open Leave' />
                {payroll ? <Stat label='Payroll' value={lastPaid ? naira(lastPaid.net) : 'None approved'} note={`${lastPaid ? `${monthLong(lastPaid.month)}. ` : ''}${payroll.atHr} being prepared, ${payroll.withFinance} with finance`} onOpen={() => onOpen('payroll')} openLabel='Open Payroll' /> : null}
                {loans ? <Stat label='Loans owed' value={naira(loans.owed)} note={`${countOf(loans.running, 'loan', 'loans')} being repaid, ${loans.waiting} waiting`} tone={loans.waiting ? 'warn' : ''} onOpen={() => onOpen('loans')} openLabel='Open Loans' /> : null}
            </div>
            {payroll ? <PayChart months={payroll.months} /> : null}
            <div className='hrm-dash-pair'>
                <Card title='Staff by location'><RankBars rows={headcount.byLocation.map((row) => ({ name: row.name, value: row.count }))} format={(value) => Number(value).toLocaleString()} empty='No staff yet.' /></Card>
                <Card title='Staff by department'><RankBars rows={headcount.byDepartment.map((row) => ({ name: row.name, value: row.count }))} format={(value) => Number(value).toLocaleString()} empty='No staff yet.' /></Card>
            </div>
            <div className='hrm-dash-pair'>
                <Card title='Away today'>
                    {!leave.onLeaveToday.length ? <p className='ux-note'>Nobody is on approved leave today.</p> : (
                        <ul className='hrm-dash-list'>{leave.onLeaveToday.map((row) => <li key={row.employeeId}><strong><Person id={row.employeeId} name={row.name} /></strong><span>{row.leaveType || 'Leave'}, back after {showDay(row.until)}</span></li>)}</ul>
                    )}
                </Card>
                {recent ? (
                    <Card title='Recent activity' actions={<Button small onClick={() => onOpen('access')}>Audit log</Button>}>
                        {!recent.length ? <p className='ux-note'>Nothing yet.</p> : (
                            // eslint-disable-next-line react/no-array-index-key
                            <ul className='hrm-dash-list'>{recent.slice(0, 6).map((row, index) => <li key={`${row.at}-${index}`}><strong>{row.action[0].toUpperCase() + row.action.slice(1)} {row.entity}{row.id ? ` ${row.id.length > 12 ? '' : row.id}` : ''}</strong><span>{row.by}, {showDay(row.at)}</span></li>)}</ul>
                        )}
                    </Card>
                ) : null}
            </div>
        </div>
    )
}

export default HrmDashboard
