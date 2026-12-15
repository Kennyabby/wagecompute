// Which warehouses sales and purchases can use.
//
// Each warehouse may carry two switches set in Settings: salesLocation and
// purchaseLocation. Workspaces set up before the switches existed have
// neither, so each falls back to how the app behaved then: every warehouse
// except the primary purchase location sold, and purchases could go to any
// warehouse with product categories.
//
// Pickers for new work use sellsNow and buysNow. Screens that show records
// already made use soldFrom, so switching a location off later never hides
// the sales that were made there.

const isSet = (value) => typeof value === 'boolean'

export const sellsNow = (place) => !!place && (isSet(place.salesLocation) ? place.salesLocation : !place.purchase)

// The primary purchase location always takes purchases. Everything else
// follows its own switch, or the old rule when the switch was never set.
export const buysNow = (place) => !!place && (place.purchase === true || (isSet(place.purchaseLocation) ? place.purchaseLocation : !!(place.productCategories || []).length))

// soldBefore is set by the server once a warehouse has been a sales location.
// Before the switches were first saved, the old rule is all there is.
export const soldFrom = (place) => !!place && (sellsNow(place) || place.soldBefore === true || (!isSet(place.salesLocation) && !place.purchase))

// Gives every warehouse both switches, matching how it behaves today, so the
// first save after this change moves nothing.
export const withSwitches = (place) => ({
    ...place,
    salesLocation: sellsNow(place),
    purchaseLocation: buysNow(place),
})
