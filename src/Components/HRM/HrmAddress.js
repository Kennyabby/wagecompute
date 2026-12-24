import { Navigate, useParams } from 'react-router-dom'

// HRM keeps its pages as tabs of /hrm. The reference names each page by its
// own address (/hrm/self, /hrm/approvals and so on), and people type or bookmark
// those, so each one opens the tab that holds that page. An address not listed
// opens HRM where the person usually lands.
export const HRM_ADDRESSES = {
    self: 'me',
    me: 'me',
    dashboard: 'dashboard',
    employees: 'employees',
    documents: 'employees',
    appraisals: 'employees',
    'salary-history': 'employees',
    attendance: 'attendance',
    'attendance-settings': 'attendance',
    'offsite-adjustments': 'attendance',
    leave: 'leave',
    approvals: 'leave',
    payroll: 'payroll',
    payslips: 'payroll',
    pension: 'payroll',
    'allowance-settings': 'payroll',
    loans: 'loans',
    'salary-config': 'salary',
    'payroll-formulas': 'salary',
    paye: 'salary',
    departments: 'lists',
    levels: 'lists',
    'housing-cost-levels': 'lists',
    designations: 'lists',
    banks: 'lists',
    'leave-types': 'lists',
    holidays: 'lists',
    lists: 'lists',
    users: 'access',
    roles: 'access',
    permissions: 'access',
    authentication: 'access',
    'audit-logs': 'access',
    access: 'access',
}

const HrmAddress = () => {
    const { page } = useParams()
    const tab = HRM_ADDRESSES[String(page || '').toLowerCase()]
    return <Navigate replace to={tab ? `/hrm?tab=${tab}` : '/hrm'} />
}

export default HrmAddress
