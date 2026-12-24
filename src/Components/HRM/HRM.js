import { useCallback, useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Card, Empty, LoadFailed, Loading, SectionHead, Tabs } from '../Shared/ui/kit'
import { useKept, withPlace } from '../Shared/ui/place'
import HrmAccess from './HrmAccess'
import HrmAttendance, { seesAttendanceTab } from './HrmAttendance'
import HrmDashboard from './HrmDashboard'
import HrmApprovals, { seesApprovals } from './HrmApprovals'
import HrmEmployees, { readsAllAppraisals, readsAllDocuments, readsPeople } from './HrmEmployees'
import HrmLeave, { seesLeaveTab } from './HrmLeave'
import HrmLists, { LIST_TABS } from './HrmLists'
import HrmLoans, { seesLoansTab } from './HrmLoans'
import HrmMyHR from './HrmMyHR'
import HrmPayroll, { readsPayroll } from './HrmPayroll'
import HrmSalary from './HrmSalary'
import { hasRole, holds } from './hrmShared'
import './HRM.css'

const opensDashboard = (me) => me.superAdmin || hasRole(me, 'hr_admin', 'finance_manager', 'department_manager', 'store_manager') || holds(me, 'employee_management')

/**
 * Where someone lands on their first visit (plan U7): HR and finance on the
 * dashboard, managers on what is waiting for them, staff on My HR.
 */
const landingOf = (me, tabs) => {
    const has = (key) => tabs.some((item) => item.key === key)
    if (!me) return tabs[0]?.key
    if ((me.superAdmin || hasRole(me, 'hr_admin', 'finance_manager')) && has('dashboard')) return 'dashboard'
    if (hasRole(me, 'department_manager', 'store_manager')) return has('leave') ? 'leave' : has('dashboard') ? 'dashboard' : tabs[0]?.key
    if (me.employee && has('me')) return 'me'
    // My HR is always listed; without a linked record it only explains how to
    // link one, so land on the first tab that does work for this person.
    return (tabs.find((item) => item.key !== 'me') || tabs[0])?.key
}

/**
 * The HRM module (wageserver/UserModule/HRM). Which tabs show comes from
 * /hrm/access/me, what the server says this person holds; every route checks
 * again, so a tab shown by mistake would still be refused.
 */
const HRM = () => {
    const { storePath, fetchServer, server, company, companyRecord, centralCompany, setAlert, setAlertState, setAlertTimeout, fileSrc, paymentMethods } = useContext(ContextProvider)
    const [me, setMe] = useState(null)
    const [load, setLoad] = useState('loading')
    const [problem, setProblem] = useState('')
    // Blank until the person picks a tab, so the first visit lands where their
    // template points (plan U7) and Back still returns to the tab they chose.
    const [tab, setTab] = useKept('tab', new URLSearchParams(window.location.search).get('tab') || '')

    useEffect(() => {
        storePath('hrm')
        document.title = 'HRM | Enterprise Compute Central'
    }, [storePath])

    const ask = useCallback((path, body) => fetchServer('POST', body, path, server), [fetchServer, server])
    const say = useCallback((text, tone = 'success') => { setAlertState(tone); setAlert(text); setAlertTimeout(tone === 'error' ? 6000 : 3500) }, [setAlert, setAlertState, setAlertTimeout])
    const upload = useCallback((file, collection) => uploadFile(file, '/HRM', Date.now(), company, collection, server), [company, server])

    const loadMe = async () => {
        const resp = await ask('hrm/access/me', {})
        if (resp.err || !resp.keys) { setProblem(resp.mess || ''); setLoad('failed'); return }
        setMe(resp)
        setLoad('ready')
    }
    useEffect(() => { loadMe() }, [company]) // eslint-disable-line react-hooks/exhaustive-deps

    const tabs = me ? [
        ...(opensDashboard(me) ? [{ key: 'dashboard', label: 'Dashboard' }] : []),
        // Shown to everyone. A sign-in not linked to an employee record sees how
        // to link it, since an owner or admin with no record would otherwise
        // never find the self-service page at all.
        { key: 'me', label: 'My HR' },
        ...(readsPeople(me) || readsAllDocuments(me) || readsAllAppraisals(me) ? [{ key: 'employees', label: 'Employees' }] : []),
        ...(LIST_TABS.some((item) => holds(me, { departments: 'department_management', designations: 'designation_management', locations: 'department_management', levels: 'level_management', housingLevels: 'housing_cost_level_management', banks: 'bank_management', docTypes: 'document_type_management', leaveTypes: 'leave_type_management', holidays: 'holiday_management' }[item.key])) || hasRole(me, 'super_admin', 'hr_admin', 'finance_manager') ? [{ key: 'lists', label: 'Lists' }] : []),
        ...(seesAttendanceTab(me) ? [{ key: 'attendance', label: 'Attendance' }] : []),
        ...(seesApprovals(me) ? [{ key: 'approvals', label: 'Approvals' }] : []),
        ...(seesLeaveTab(me) ? [{ key: 'leave', label: 'Leave' }] : []),
        ...(readsPayroll(me) ? [{ key: 'payroll', label: 'Payroll' }] : []),
        ...(seesLoansTab(me) ? [{ key: 'loans', label: 'Loans' }] : []),
        { key: 'salary', label: 'Salary and tax' },
        ...(holds(me, 'user_management') || holds(me, 'audit_log_view') || hasRole(me, 'super_admin', 'hr_admin') ? [{ key: 'access', label: 'Access' }] : []),
    ] : []
    const current = tabs.some((item) => item.key === tab) ? tab : landingOf(me, tabs)

    const props = { me, ask, say }
    return (
        <main className='ux hrm'>
            <SectionHead
                title='HRM'
                description={me ? `${me.superAdmin ? 'You hold every HRM permission.' : me.locations ? 'You see the staff at your own locations.' : 'You see what your HRM permissions allow.'}` : 'People, pay and access.'}
            />
            {load === 'loading' ? <Card><Loading label='Opening HRM' rows={5} /></Card>
                : load === 'failed' ? <Card><LoadFailed onRetry={() => { setLoad('loading'); loadMe() }}>{problem || 'HRM could not be opened. Check the connection and try again.'}</LoadFailed></Card>
                    : !current ? <Card><Empty title='Nothing here for you yet'>An HR super admin gives HRM permissions on the Access tab.</Empty></Card>
                        : (
                            <>
                                <Tabs label='HRM' items={tabs} value={current} onChange={setTab} />
                                {current === 'dashboard' ? <HrmDashboard ask={ask} onOpen={setTab} />
                                    : current === 'me' ? (me.employee
                                        ? <HrmMyHR {...props} fileSrc={fileSrc} company={companyRecord} logoUrl={centralCompany?.logoUrl || ''} />
                                        : (
                                            <Card title='My HR'>
                                                <Empty title='Your sign-in is not linked to an employee record'>
                                                    My HR shows your own record, payslips, attendance, leave, loans and pension once it is linked. On the Employees tab, open your record and put {me.emailid} in its Email ID. Anyone who can edit employees can do this.
                                                </Empty>
                                            </Card>
                                        ))
                                    : current === 'employees' ? <HrmEmployees {...props} fileSrc={fileSrc} upload={upload} company={companyRecord?.name || company} />
                                    : current === 'lists' ? <HrmLists {...props} />
                                        : current === 'attendance' ? <HrmAttendance {...props} company={companyRecord} logoUrl={centralCompany?.logoUrl || ''} />
                                        : current === 'approvals' ? <HrmApprovals {...props} paymentMethods={paymentMethods || []} />
                                        : current === 'leave' ? <HrmLeave {...props} />
                                        : current === 'payroll' ? <HrmPayroll {...props} />
                                        : current === 'loans' ? <HrmLoans {...props} paymentMethods={paymentMethods || []} />
                                        : current === 'salary' ? <HrmSalary {...props} />
                                            : <HrmAccess {...props} />}
                            </>
                        )}
        </main>
    )
}

export default withPlace(HRM)
