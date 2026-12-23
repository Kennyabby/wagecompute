import { useCallback, useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Card, Empty, LoadFailed, Loading, SectionHead, Tabs } from '../Shared/ui/kit'
import { useKept, withPlace } from '../Shared/ui/place'
import HrmAccess from './HrmAccess'
import HrmAttendance, { seesAttendanceTab } from './HrmAttendance'
import HrmEmployees from './HrmEmployees'
import HrmLists, { LIST_TABS } from './HrmLists'
import HrmSalary from './HrmSalary'
import { hasRole, holds } from './hrmShared'
import './HRM.css'

/**
 * The HRM module (wageserver/UserModule/HRM). Which tabs show comes from
 * /hrm/access/me, what the server says this person holds; every route checks
 * again, so a tab shown by mistake would still be refused.
 */
const HRM = () => {
    const { storePath, fetchServer, server, company, companyRecord, centralCompany, setAlert, setAlertState, setAlertTimeout, fileSrc } = useContext(ContextProvider)
    const [me, setMe] = useState(null)
    const [load, setLoad] = useState('loading')
    const [problem, setProblem] = useState('')
    const [tab, setTab] = useKept('tab', 'employees')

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
        ...(holds(me, 'employee_management') || hasRole(me, 'super_admin', 'hr_admin', 'department_manager', 'store_manager') ? [{ key: 'employees', label: 'Employees' }] : []),
        ...(LIST_TABS.some((item) => holds(me, { departments: 'department_management', designations: 'designation_management', locations: 'department_management', levels: 'level_management', housingLevels: 'housing_cost_level_management', banks: 'bank_management', docTypes: 'document_type_management', leaveTypes: 'leave_type_management', holidays: 'holiday_management' }[item.key])) || hasRole(me, 'super_admin', 'hr_admin', 'finance_manager') ? [{ key: 'lists', label: 'Lists' }] : []),
        ...(seesAttendanceTab(me) ? [{ key: 'attendance', label: 'Attendance' }] : []),
        { key: 'salary', label: 'Salary and tax' },
        ...(holds(me, 'user_management') || holds(me, 'audit_log_view') || hasRole(me, 'super_admin', 'hr_admin') ? [{ key: 'access', label: 'Access' }] : []),
    ] : []
    const current = tabs.some((item) => item.key === tab) ? tab : tabs[0]?.key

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
                                {current === 'employees' ? <HrmEmployees {...props} fileSrc={fileSrc} upload={upload} company={companyRecord?.name || company} />
                                    : current === 'lists' ? <HrmLists {...props} />
                                        : current === 'attendance' ? <HrmAttendance {...props} company={companyRecord} logoUrl={centralCompany?.logoUrl || ''} />
                                        : current === 'salary' ? <HrmSalary {...props} />
                                            : <HrmAccess {...props} />}
                            </>
                        )}
        </main>
    )
}

export default withPlace(HRM)
