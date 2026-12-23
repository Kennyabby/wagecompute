import { Fragment, useState } from 'react'
import { Button, Card, Field, Notice, TableRoom } from '../Shared/ui/kit'

// Moving a workspace from basic Payroll to HRM (wageserver
// UserModule/HRM/hrmSwitch.js). The check changes nothing; the move needs the
// admin's own password and cannot be undone, so the page says so before it
// asks. The server checks the workspace, the person and the password again.

const naira = (value) => `NGN ${Number(value || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`
const keyName = (key) => key.replace(/_/g, ' ').replace(/^./, (first) => first.toUpperCase())
const TEMPLATE_NAMES = { finance_manager: 'Finance manager template' }

/**
 * Shown to workspace admins on basic Payroll. `onMoved` runs once the
 * workspace is on HRM, so the app can reload its module list.
 */
const HrmSwitchCard = ({ fetchServer, server, path = 'hrm-switch', database = '', onMoved, say }) => {
    const [check, setCheck] = useState(null)
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    const [password, setPassword] = useState('')
    const central = !!database
    const ask = (step, body = {}) => fetchServer('POST', { ...body, ...(central ? { database } : {}) }, `${central ? 'admin/' : ''}${path}/${step}`, server)

    const look = async () => {
        setBusy('check')
        setProblem('')
        const resp = await ask('check')
        setBusy('')
        if (resp.err || !resp.ok) { setProblem(resp.mess || 'The check could not be made. Try again.'); return }
        setCheck(resp)
    }
    const move = async () => {
        setBusy('run')
        setProblem('')
        const resp = await ask('run', central ? { confirm: password } : { password })
        setBusy('')
        if (resp.err || !resp.ok) { setProblem(resp.mess || 'The move did not finish. Run it again: it carries on from where it stopped.'); return }
        setPassword('')
        say?.(central ? 'The workspace is on HRM.' : 'Your workspace is on HRM. Opening it now.')
        onMoved?.(resp)
    }

    if (check?.done) {
        return (
            <Card title='HRM' description='This workspace is on HRM.'>
                <p className='ux-muted'>Moved to HRM{check.switchedAt ? ` on ${new Date(check.switchedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}{check.switchedBy ? ` by ${check.switchedBy}` : ''}.</p>
            </Card>
        )
    }

    const counts = check?.counts
    return (
        <Card
            title='Move to HRM'
            description='HRM replaces basic Payroll with leave, loans, payslips by email, pension, salary history and approvals by template. Check what moves over first; the check changes nothing.'
            footer={check?.allowed ? (
                <>
                    <span className='ux-muted ux-push'>{central ? 'Type the database name to confirm.' : 'Enter your own password to confirm.'}</span>
                    <Button variant='primary' disabled={!!busy || !password} onClick={move}>{busy === 'run' ? 'Moving the records' : 'Move to HRM now'}</Button>
                </>
            ) : (
                <Button variant='primary' disabled={!!busy} onClick={look}>{busy === 'check' ? 'Checking' : check ? 'Check again' : 'Check what moves over'}</Button>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {!check ? <p className='ux-muted'>Your employees, salaries, months of attendance and pay slips stay as they are. The check lists what HRM adds to them before anything changes.</p> : (
                <div className='hrm-switch'>
                    {check.blockers?.length ? <Notice tone='warn' title='Not yet'>{check.blockers.map((text) => <p key={text}>{text}</p>)}{!check.trial && !check.ordered ? <p>Add HRM under Add modules first. It is charged from the next renewal.</p> : null}</Notice> : null}
                    <Notice tone='info' title='This cannot be undone'>{check.oneWay}</Notice>
                    <dl className='hrm-switch-facts'>
                        <dt>Employees</dt><dd>{counts.employees}</dd>
                        <dt>Salaries carried into salary history</dt><dd>{counts.salaries}, all as basic pay so nobody's pay changes</dd>
                        <dt>Months of basic Payroll</dt><dd>{counts.months}, with {counts.slips} saved pay slips, kept and readable in HRM</dd>
                        <dt>Debts carried to the first HRM month</dt><dd>{counts.openingDebts ? `${counts.openingDebts}, ${naira(counts.openingDebtTotal)} in all` : 'None'}</dd>
                        <dt>Work locations made from your warehouses</dt><dd>{counts.locations || 'None needed'}</dd>
                        <dt>How pay is worked out</dt><dd>{check.payRule}</dd>
                        <dt>Monthly price</dt><dd>{check.price.monthlyAfter !== null && check.price.monthlyAfter !== undefined ? `${check.price.monthlyNow !== null ? `${naira(check.price.monthlyNow)} now, ` : ''}${naira(check.price.monthlyAfter)} on HRM. ` : ''}{check.price.when}</dd>
                    </dl>
                    {check.warnings?.length ? <Notice tone='warn' title='Worth a look first'>{check.warnings.map((text) => <p key={text}>{text}</p>)}</Notice> : null}
                    {check.grants?.length ? (
                        <>
                            <h3 className='ux-section'>HRM access each sign-in gets</h3>
                            <p className='ux-muted'>From what they can do in basic HR now. Owners and admins hold everything already. Nobody loses anything they have.</p>
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Sign-in</th><th>Gets</th></tr></thead>
                                    <tbody>{check.grants.map((grant) => (
                                        <tr key={grant.emailid}><td>{grant.emailid}</td><td>{[...grant.templates.map((key) => TEMPLATE_NAMES[key] || keyName(key)), ...grant.keys.map(keyName)].map((name, index) => <Fragment key={name}>{index ? ', ' : ''}{name}</Fragment>)}</td></tr>
                                    ))}</tbody>
                                </table>
                            </TableRoom>
                        </>
                    ) : null}
                    {check.allowed ? (
                        <Field label={central ? 'Database name' : 'Your password'}>
                            <input type={central ? 'text' : 'password'} autoComplete={central ? 'off' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} />
                        </Field>
                    ) : null}
                </div>
            )}
        </Card>
    )
}

export default HrmSwitchCard
