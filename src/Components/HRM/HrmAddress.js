import { Navigate, useParams } from 'react-router-dom'

// HRM keeps its pages as tabs of /hrm. The reference names each page by its
// own address (/hrm/self, /hrm/approvals and so on), and people type or bookmark
// those, so each one opens the tab that holds that page, and the view inside
// it when it has one ('tab/view'). A view the person cannot see falls back to
// the tab's first. An address not listed opens HRM where the person usually lands.
export const HRM_ADDRESSES = {
    self: 'me',
    me: 'me',
    dashboard: 'dashboard',
    employees: 'employees',
    documents: 'employees/documents',
    appraisals: 'employees/appraisals',
    'salary-history': 'employees',
    attendance: 'attendance',
    'attendance-settings': 'attendance/settings',
    'offsite-adjustments': 'attendance/offsite',
    leave: 'leave',
    approvals: 'approvals',
    payroll: 'payroll',
    payslips: 'payroll/payslips',
    pension: 'payroll/pension',
    'allowance-settings': 'payroll/allowances',
    loans: 'loans',
    'salary-config': 'salary/structures',
    'payroll-formulas': 'salary/rules',
    paye: 'salary/preview',
    departments: 'lists/departments',
    levels: 'lists/levels',
    'housing-cost-levels': 'lists/housingLevels',
    designations: 'lists/designations',
    banks: 'lists/banks',
    'leave-types': 'lists/leaveTypes',
    holidays: 'lists/holidays',
    lists: 'lists',
    users: 'access/grants',
    roles: 'access/templates',
    permissions: 'access/grants',
    authentication: 'access/twoStep',
    'two-step': 'access/twoStep',
    security: 'access/security',
    'audit-logs': 'access/audit',
    access: 'access',
}

const HrmAddress = () => {
    const { page } = useParams()
    const [tab, view] = String(HRM_ADDRESSES[String(page || '').toLowerCase()] || '').split('/')
    return <Navigate replace to={tab ? `/hrm?${new URLSearchParams(view ? { tab, view } : { tab })}` : '/hrm'} />
}

export default HrmAddress
