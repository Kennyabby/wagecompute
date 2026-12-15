import { buysNow, sellsNow, soldFrom, withSwitches } from './locations'

// A workspace as it was before the switches existed.
const store = { name: 'store', purchase: true, productCategories: ['drinks'] }
const bar = { name: 'bar', productCategories: ['drinks'] }
const office = { name: 'office' }

test('places saved before the switches behave as they always did', () => {
    expect([store, bar, office].map(sellsNow)).toEqual([false, true, true])
    expect([store, bar, office].map(buysNow)).toEqual([true, true, false])
    expect([store, bar, office].map(soldFrom)).toEqual([false, true, true])
})

test('filling in the switches changes nothing', () => {
    for (const place of [store, bar, office]) {
        const filled = withSwitches(place)
        expect(sellsNow(filled)).toBe(sellsNow(place))
        expect(buysNow(filled)).toBe(buysNow(place))
        expect(soldFrom(filled)).toBe(soldFrom(place))
    }
})

test('several places can sell and several can take purchases', () => {
    const places = [
        { ...store, salesLocation: true, purchaseLocation: true },
        { ...bar, salesLocation: true, purchaseLocation: true },
        { ...office, salesLocation: false, purchaseLocation: true },
    ]
    expect(places.filter(sellsNow).map((place) => place.name)).toEqual(['store', 'bar'])
    expect(places.filter(buysNow).map((place) => place.name)).toEqual(['store', 'bar', 'office'])
})

test('the primary purchase place always takes purchases', () => {
    expect(buysNow({ ...store, purchaseLocation: false })).toBe(true)
})

test('a place that stopped selling still shows its past sales', () => {
    const stopped = { ...bar, salesLocation: false, soldBefore: true }
    expect(sellsNow(stopped)).toBe(false)
    expect(soldFrom(stopped)).toBe(true)
})

test('a place set up never to sell is not a past sales place', () => {
    expect(soldFrom({ ...office, salesLocation: false })).toBe(false)
})

test('nothing is no place', () => {
    expect([sellsNow(null), buysNow(undefined), soldFrom(null)]).toEqual([false, false, false])
})
