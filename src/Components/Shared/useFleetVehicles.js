import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'

/**
 * The fleet vehicles a till may charge (Forecourt, Fleet), as
 * [{ vehicleId, plate, folioNo, drivers }]. Kept per person for when the till
 * is offline. The server checks the vehicle, its driver and its limit again
 * when the payment arrives. Without the module the list is empty and Charge
 * to folio is as it was.
 */
const NONE = []
const useFleetVehicles = () => {
    const { fetchServer, server, company, enabledModules, companyRecord } = useContext(ContextProvider)
    const has = (enabledModules || []).includes('forecourt')
    const keyOf = `fleet:${company || ''}:${companyRecord?.emailid || ''}`
    const [vehicles, setVehicles] = useState(() => {
        try { return JSON.parse(window.localStorage.getItem(keyOf) || 'null') || NONE } catch (e) { return NONE }
    })
    useEffect(() => {
        if (!has) return undefined
        let live = true
        Promise.resolve(fetchServer('POST', {}, 'forecourt/fleet/till', server)).then((resp) => {
            if (!live || !resp?.ok || !Array.isArray(resp.vehicles)) return
            setVehicles(resp.vehicles)
            try { window.localStorage.setItem(keyOf, JSON.stringify(resp.vehicles)) } catch (e) { /* loaded again next time */ }
        }).catch(() => {})
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [has, keyOf])
    return has ? vehicles : NONE
}

export default useFleetVehicles
