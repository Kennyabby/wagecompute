import { useCallback, useContext, useEffect } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { whoIs } from '../Purchase/purchaseFields'

// Records keep the login of whoever wrote, approved or posted them. Screens
// show "Name (login)", the same as Purchase and Expenses, so two people who
// share a name can still be told apart. Without the employee list (not loaded
// yet, or not open to this user) the login alone is shown.
const useWho = () => {
    const { employees, getEmployees, company, profiles } = useContext(ContextProvider)
    const missing = !Array.isArray(employees) || !employees.length
    useEffect(() => {
        if (missing && company && getEmployees) getEmployees(company, null, true)
    }, [missing, company]) // eslint-disable-line react-hooks/exhaustive-deps
    // Someone who signs in but has no employee record (an admin, an
    // approver added only for sign-in) is named from their sign-in profile,
    // where this user may see the profiles.
    return useCallback((login) => {
        const shown = whoIs(employees, login)
        if (shown !== String(login || '') || !login) return shown
        const key = String(login).trim().toLowerCase()
        const profile = (profiles || []).find((p) => String(p?.emailid || '').trim().toLowerCase() === key)
        const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || profile?.name || ''
        return name && name.toLowerCase() !== key ? `${name} (${login})` : shown
    }, [employees, profiles])
}

export default useWho
