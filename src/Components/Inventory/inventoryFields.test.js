import { levelsByPlace, placeOfKey } from './inventoryFields'

// The server stores restock levels under encoded place names (stockRules
// placeKey), because a stored key cannot hold a dot or start with $.
test('stored place keys read back as the place names', () => {
    expect(placeOfKey('Store No%2E 2')).toBe('Store No. 2')
    expect(placeOfKey('%24main')).toBe('$main')
    expect(placeOfKey('a%252Eb')).toBe('a%2Eb')
    expect(placeOfKey('100%25')).toBe('100%')
    expect(levelsByPlace({ 'Shop No%2E 2': 7, store: 50 })).toEqual({ 'Shop No. 2': 7, store: 50 })
    expect(levelsByPlace(undefined)).toEqual({})
})
