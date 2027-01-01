import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Notice, SectionHead } from '../Shared/ui/kit'
import { fitsIndustry } from '../Shared/industryFit'
import { ControlCard } from '../Inventory/UnitsTab'
import '../Inventory/InventoryPage.css'

// The same card as Inventory's Settings tab, editing the same stockControl
// record through the same admin-only route (/inventory/saveStockControl), so
// it can be found from either place.
const StockControlSettings = ({ isAdmin }) => {
    const { centralCompany, enabledModules, settings, fetchServer, server, company, companyRecord, getSettings, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const fit = fitsIndustry(centralCompany, enabledModules)
    const [busy, setBusy] = useState(false)
    const control = (settings || []).find((entry) => entry?.name === 'stockControl') || {}
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const act = async (path, body, fallback, after, onProblem) => {
        setBusy(true)
        try {
            const resp = await ask(path, body)
            if (!resp || resp.err || resp.ok === false) {
                const problem = resp?.mess || fallback
                if (onProblem) onProblem(problem)
                else { setAlertState('error'); setAlert(problem); setAlertTimeout(5000) }
                return
            }
            setAlertState('success')
            setAlert(resp.mess || 'Saved.')
            setAlertTimeout(3000)
            getSettings(company, companyRecord)
            if (after) after(resp)
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <SectionHead title='Stock control' description={`Expiry tracking, first expiring first out${fit.part('product:menu') ? ', the daily stock alert and the public menu address' : ' and the daily stock alert'}. Inventory, Settings shows the same card.`} />
            {isAdmin
                ? <ControlCard fit={fit} key={String(control.updatedAt || 'new')} snap={{ control }} ask={ask} act={act} busy={busy} />
                : <Notice tone='warn' title='Admins only'>Only a workspace admin can change stock control.</Notice>}
        </>
    )
}

export default StockControlSettings
