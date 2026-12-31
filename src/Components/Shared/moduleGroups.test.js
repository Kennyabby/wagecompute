import { groupModules } from './moduleGroups'

const profiles = [
    { key: 'healthcare', name: 'Healthcare', suggestedModules: ['clinic', 'inventory'] },
    { key: 'agriculture', name: 'Agriculture', suggestedModules: ['farm', 'inventory'] },
    { key: 'retail', name: 'Retail', suggestedModules: ['inventory'] },
]
const apps = [{ key: 'inventory' }, { key: 'clinic' }, { key: 'farm' }]
const shape = (groups) => groups.map(({ title, rows }) => [title, rows.map(({ app, note }) => [app.key, note])])

test('without an industry every module is offered, with whose each special one is', () => {
    expect(shape(groupModules(apps, { industry: 'general', profiles }))).toEqual([
        ['For any business', [['inventory', '']]],
        ['Made for particular industries', [['clinic', 'Made for Healthcare'], ['farm', 'Made for Agriculture']]],
    ])
})

test('the workspace\u2019s own industry leads and nothing is lost', () => {
    const groups = groupModules(apps, { industry: 'healthcare', profiles })
    expect(shape(groups)).toEqual([
        ['For Healthcare', [['inventory', ''], ['clinic', '']]],
        ['Made for particular industries', [['farm', 'Made for Agriculture']]],
    ])
})
