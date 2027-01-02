import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'

// Goods received before their vendor's invoice stand at the cost expected,
// and so does whatever was sold, used or written off from them. Every table
// with a cost shows that part in a column of its own, while the workspace
// buys in two steps or has goods still waiting for an invoice
// (wageserver Inventory/expectedCosts.js).

const NONE = { waiting: 0, assets: 0, byLine: {}, byOrder: {}, byRef: {}, byProduct: {}, byPlace: {}, byReceipt: {}, byCostLine: {}, byDay: {} }
const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100
export const EXPECTED_LABEL = 'Expected cost'
export const EXPECTED_HELP = 'The part of the cost that comes from goods with no vendor invoice yet. It can change once the invoice is recorded.'

export const EXPECTED_DEPRECIATION = 'Depreciation in it on assets with no vendor invoice yet'

export const buysInSteps = (settings) => (Array.isArray(settings) ? settings : []).some((entry) => entry?.name === 'purchaseSteps' && entry.enabled === true)

/**
 * { show, assets, waiting, line(id), order(no), ref(number), product(id), place(id, name), stock(), receipt(id, purchaseNo), costLine(id), part(id, value), days(), between(from, to) }.
 * assets is the cost of assets in the register with no invoice yet; what they
 * are depreciated by is between().depreciation. ref is any document number. part is for a figure worked out at today's cost
 * price, before it is posted. wanted: false asks for nothing.
 */
export const useExpectedCosts = (wanted = true) => {
    const { settings, fetchServer, server, company, purchase } = useContext(ContextProvider) || {}
    const [data, setData] = useState(NONE)
    const [loaded, setLoaded] = useState(false)
    // The account is made with the first purchase booked this way, so a
    // workspace that never used it is not asked at all.
    const used = (Array.isArray(settings) ? settings : []).some((entry) => ['purchaseSteps', 'assetSteps'].includes(entry?.name) && (entry.enabled || entry.account))
    useEffect(() => {
        if (!wanted || !used || !company || !fetchServer) return undefined
        let gone = false
        Promise.resolve(fetchServer('POST', {}, 'inventory/expectedCosts', server)).then((resp) => { if (gone) return; setLoaded(!!resp?.ok); if (resp?.ok) setData({ ...NONE, ...resp }) }).catch(() => {})
        return () => { gone = true }
        // fetchServer is remade on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted, used, company, purchase])
    return {
        // Someone the server does not show costs to gets no empty column either.
        show: !!wanted && loaded && (buysInSteps(settings) || data.waiting > 0),
        waiting: data.waiting,
        assets: loaded ? data.assets : 0,
        line: (id) => Math.abs(data.byLine[String(id || '')] || 0),
        order: (number) => data.byOrder[String(number || '')] || 0,
        ref: (number) => Math.abs(data.byRef[String(number || '')] || 0),
        // Everything still in stock at a cost that is only expected.
        stock: () => round2(Object.values(data.byProduct).reduce((n, p) => n + (Number(p.stock) || 0), 0)),
        costLine: (id) => data.byCostLine[String(id || '')] || 0,
        receipt: (id, purchaseNo) => data.byReceipt[`${id}|${purchaseNo || ''}`] || 0,
        place: (id, name) => data.byPlace[`${id}|${name || ''}`] || 0,
        part: (id, value) => round2((data.byProduct[String(id || '')]?.share || 0) * (Number(value) || 0)),
        product: (id) => data.byProduct[String(id || '')] || { waiting: 0, stock: 0, sales: 0, making: 0, loss: 0, counts: 0 },
        days: () => Object.entries(data.byDay),
        between: (from, to) => Object.entries(data.byDay).filter(([day]) => (!from || day >= from) && (!to || day <= to))
            .reduce((sum, [, row]) => ({ sales: sum.sales + row.sales, making: sum.making + row.making, loss: sum.loss + row.loss, counts: sum.counts + row.counts, depreciation: round2(sum.depreciation + (row.depreciation || 0)) }), { sales: 0, making: 0, loss: 0, counts: 0, depreciation: 0 }),
    }
}
