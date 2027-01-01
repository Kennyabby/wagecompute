import { getLedgerSetupStatus, EMPTY_LIST_STEPS } from './moduleSetup'

const chart = [{ name: 'Income', accounts: [{ 'g/l code': 40010, name: 'Room sales' }] }]
const linked = (modules) => [{ name: 'accountingMappings', modules }]

describe('accommodation setup', () => {
    it('says where rooms come from when there are none, for the screen and the setup helper alike', () => {
        const status = getLedgerSetupStatus('accommodations', linked({ accommodations: { revenueAccount: 40010, receivableAccount: 40010, roomMappings: [] }, paymentMethods: [{ key: 'cash', accountCode: 40010 }] }), chart)
        expect(status.ready).toBe(false)
        expect(status.ledgerMissing).toContain(EMPTY_LIST_STEPS.Room)
        expect(status.helperMissing).toContain(EMPTY_LIST_STEPS.Room)
        expect(EMPTY_LIST_STEPS.Room).toMatch(/Inventory .*category "room".*Accounting Links.*Save Links/)
        expect(status.ledgerMissing.join(' ')).not.toMatch(/not available yet/)
    })

    it('every list with no rows names a place to add them and the links step', () => {
        Object.values(EMPTY_LIST_STEPS).forEach((step) => expect(step).toMatch(/Settings, Accounting Links, press Refresh Links and Save Links/))
    })
})

it('a shop is not asked to link rentals or rooms', () => {
    const fit = { part: (name) => !['link:rentals', 'link:accommodations'].includes(name) }
    const missing = (options) => getLedgerSetupStatus('dashboard', linked({}), chart, options).ledgerMissing.join(' ')
    expect(missing({ fit })).not.toMatch(/Rental|Accommodation/)
    expect(missing({ fit })).toMatch(/Inventory asset/)
    expect(missing({})).toMatch(/Rental revenue/)
})
