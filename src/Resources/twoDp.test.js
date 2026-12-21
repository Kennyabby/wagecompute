import { twoDp, twoDpRows } from './twoDp'
import { capOptions } from './twoDecimals'

describe('two decimal places', () => {
    it('rounds figures to the cent and leaves everything else alone', () => {
        expect(twoDp(2916.6666666666665)).toBe(2916.67)
        expect(twoDp(1.005)).toBe(1.01)
        expect(twoDp(35000)).toBe(35000)
        expect(twoDp('12.3456')).toBe('12.3456')
        expect(twoDp(undefined)).toBe(undefined)
        expect(twoDp(null)).toBe(null)
    })

    it('rounds every number in sheet rows', () => {
        expect(twoDpRows([['Cash', 2916.6666], ['Bank', 4083.3333]])).toEqual([['Cash', 2916.67], ['Bank', 4083.33]])
        expect(twoDpRows([{ name: 'VIP', amount: 2283.3333333 }])).toEqual([{ name: 'VIP', amount: 2283.33 }])
    })

    it('holds number formatting to 2 places', () => {
        expect(capOptions()).toEqual({ maximumFractionDigits: 2 })
        expect(capOptions({ maximumFractionDigits: 4 })).toEqual({ maximumFractionDigits: 2 })
        expect(capOptions({ minimumFractionDigits: 3 })).toEqual({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
        expect(capOptions({ maximumFractionDigits: 0 })).toEqual({ maximumFractionDigits: 0 })
        expect(capOptions({ style: 'percent' })).toEqual({ style: 'percent' })
        expect((2916.6666).toLocaleString('en-US')).toBe('2,916.67')
    })
})
