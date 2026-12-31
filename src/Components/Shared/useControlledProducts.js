import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'

/**
 * Which products are controlled (Controlled products), and whether the
 * signed-in person may sell them. The till asks for the prescription before
 * a controlled line goes on an order; the server refuses the order without
 * it anyway. Kept per person for when the till is offline. Without the module
 * nothing is controlled, so nothing changes.
 */
const useControlledProducts = () => {
    const { fetchServer, server, company, enabledModules, companyRecord } = useContext(ContextProvider)
    const has = (enabledModules || []).includes('controlled')
    const keyOf = `controlled:${company || ''}:${companyRecord?.emailid || ''}`
    const [state, setState] = useState(() => {
        try {
            const saved = JSON.parse(window.localStorage.getItem(keyOf) || 'null')
            return saved ? { byId: new Map(saved.products.map((p) => [p.productId, p])), maySell: !!saved.maySell } : EMPTY
        } catch (e) { return EMPTY }
    })
    useEffect(() => {
        if (!has) { setState(EMPTY); return undefined }
        let live = true
        Promise.resolve(fetchServer('POST', {}, 'controlled/list', server)).then((resp) => {
            if (!live || !resp?.ok || !Array.isArray(resp.products)) return
            setState({ byId: new Map(resp.products.map((p) => [p.productId, p])), maySell: !!resp.maySell })
            try { window.localStorage.setItem(keyOf, JSON.stringify({ products: resp.products, maySell: !!resp.maySell })) } catch (e) { /* reloaded next time */ }
        }).catch(() => {})
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [has, keyOf])
    return has ? state : EMPTY
}
const EMPTY = { byId: new Map(), maySell: false }

export default useControlledProducts
