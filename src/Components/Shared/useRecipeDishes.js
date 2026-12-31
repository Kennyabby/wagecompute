import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'

/**
 * Dishes made to order from a recipe (Kitchen display and recipes). The
 * kitchen holds their ingredients, not the dish, so the till and Delivery do
 * not refuse them for having no stock of the dish; the server checks the
 * ingredients when the sale reaches it. Kept for when the device is offline.
 * Without the module the set is always empty, so nothing changes.
 */
const useRecipeDishes = () => {
    const { fetchServer, server, company, enabledModules } = useContext(ContextProvider)
    const has = (enabledModules || []).includes('kitchen')
    const keyOf = `recipeDishes:${company || ''}`
    const [dishes, setDishes] = useState(() => {
        try { return new Set(JSON.parse(window.localStorage.getItem(keyOf) || '[]')) } catch (e) { return new Set() }
    })
    useEffect(() => {
        if (!has) { setDishes(new Set()); return undefined }
        let live = true
        Promise.resolve(fetchServer('POST', {}, 'kitchen/dishes', server)).then((resp) => {
            if (!live || !resp?.ok || !Array.isArray(resp.dishes)) return
            setDishes(new Set(resp.dishes))
            try { window.localStorage.setItem(keyOf, JSON.stringify(resp.dishes)) } catch (e) { /* reloaded next time */ }
        }).catch(() => {})
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [has, keyOf])
    return has ? dishes : EMPTY
}
const EMPTY = new Set()

export default useRecipeDishes
