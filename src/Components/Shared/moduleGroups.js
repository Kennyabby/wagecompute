// The Add modules list in an order that answers "which of these are for a
// business like mine?". Any module with a price can be added by any
// workspace; the groups only say what each was made for.
// A module only one or two industries are given was made for them (Forecourt,
// School). One that more of them share is useful to anybody (Budgets).
const FEW = 2

/**
 * [{ title, about, rows: [{ app, note }] }]. The workspace's own industry
 * comes first, then what any business can use, then the modules made for
 * particular industries, each with whose they are. Without an industry the
 * first group is left out.
 */
export const groupModules = (apps = [], { industry = '', profiles = [] } = {}) => {
    const mine = profiles.find((profile) => profile.key === industry)
    const usedBy = (key) => profiles.filter((profile) => profile.suggestedModules.includes(key)).map((profile) => profile.name)
    const own = apps.filter((app) => mine?.suggestedModules.includes(app.key))
    const rest = apps.filter((app) => !own.includes(app))
    const special = (app) => { const count = usedBy(app.key).length; return count > 0 && count <= FEW }
    return [
        { title: mine ? `For ${mine.name}` : '', about: 'What businesses like yours usually have.', rows: own.map((app) => ({ app, note: '' })) },
        { title: 'For any business', about: '', rows: rest.filter((app) => !special(app)).map((app) => ({ app, note: '' })) },
        { title: 'Made for particular industries', about: 'You can add these too if part of your business does this work, such as a hotel that runs a farm.', rows: rest.filter(special).map((app) => ({ app, note: `Made for ${usedBy(app.key).join(' and ')}` })) },
    ].filter((group) => group.rows.length)
}
