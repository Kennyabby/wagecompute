import { useCallback, useContext, useEffect } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { whoIs } from '../Purchase/purchaseFields'

// Records keep the login of whoever wrote, approved or posted them. Screens
// show "Name (login)", the same as Purchase and Expenses, so two people who
// share a name can still be told apart. Without the employee list (not loaded
// yet, or not open to this user) the login alone is shown.
const useWho = () => {
    const { employees, getEmployees, company } = useContext(ContextProvider)
    const missing = !Array.isArray(employees) || !employees.length
    useEffect(() => {
        if (missing && company && getEmployees) getEmployees(company, null, true)
    }, [missing, company]) // eslint-disable-line react-hooks/exhaustive-deps
    return useCallback((login) => whoIs(employees, login), [employees])
}

export default useWho
