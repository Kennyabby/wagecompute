import { folioWordsFor } from './folioWords'

test('each industry opens folios for its own people', () => {
    const kinds = (industry) => folioWordsFor({ industryGuide: { industry } }).kinds
    expect(kinds('hospitality')).toContain('guest')
    expect(kinds('healthcare')).toEqual(['patient', 'company', 'other'])
    expect(kinds('education')).not.toContain('patient')
    expect(kinds('fuel')).toEqual(['company', 'other'])
    // No industry: every kind the server takes, as before.
    for (const company of [null, {}, { industryGuide: { industry: 'general' } }]) expect(folioWordsFor(company).kinds).toBe(null)
})
