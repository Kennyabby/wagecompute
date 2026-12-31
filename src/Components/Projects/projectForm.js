import { choices, whyField } from '../Shared/moduleKit'

// The project form, used by Projects and by Sites, and its states.

export const STATE = { proposed: ['Proposed', ''], active: ['Active', 'good'], 'on hold': ['On hold', 'warn'], closed: ['Closed', ''] }
export const BILLING = [['time', 'Approved hours, at a rate'], ['milestones', 'By milestone'], ['fixed', 'A fixed fee'], ['none', 'Not billed']]

export const firstOf = (p, today) => (p ? {
    id: p._id, name: p.name, customerId: p.customerId, managerId: p.managerId, startDay: p.startDay, endDay: p.endDay, billing: p.billing, rateCardId: p.rateCardId, fixedFee: p.fixedFee, notes: p.notes,
    members: (p.members || []).map((m) => ({ ...m, id: m.employeeId })), milestones: (p.milestones || []).map((m) => ({ id: m.id, name: m.name, dueDay: m.dueDay, amount: m.amount, stays: !!(m.billId || m.doneDay) })),
} : { startDay: today, billing: 'time', members: [], milestones: [] })

const without = (list, taken, mine) => list.filter((x) => x.id === mine || !taken.includes(x.id))

/** kind: what it is called. The fields that depend on billing come and go with it. */
export const projectFields = (data, { was, kind = 'project', site = false } = {}) => (form) => [
    { name: 'name', label: `Name of the ${kind}`, need: true, long: 80 },
    { name: 'managerId', label: 'Managed by', kind: 'select', need: true, options: choices(data.staff) },
    { name: 'customerId', label: 'Client', kind: 'select', need: site || form.billing !== 'none', options: choices(data.customers, (c) => `${c.name}${c.no ? ` (${c.no})` : ''}`), hint: 'From Customers and Vendors.' },
    { name: 'startDay', label: 'Starts', kind: 'date', need: true, max: form.endDay },
    { name: 'endDay', label: 'Ends', kind: 'date', min: form.startDay, need: !was && Number(form.budget) > 0 },
    ...(site ? [] : [
        { name: 'billing', label: 'How it is billed', kind: 'select', blank: false, options: BILLING },
        form.billing === 'time' ? { name: 'rateCardId', label: 'Rate card', kind: 'select', options: choices(data.cards, (c) => c.name), hint: 'Sets the hourly rate for each role.' } : null,
        form.billing === 'fixed' && (data.may.money || was?.billing !== 'fixed') ? { name: 'fixedFee', label: 'Fee agreed', kind: 'number', need: true } : null,
        was ? null : { name: 'status', label: 'State', kind: 'select', blank: false, options: [['active', 'Active, work can start'], ['proposed', 'Proposed, not agreed yet']] },
    ]),
    was || !data.hasBudgets || site ? null : { name: 'budget', label: 'Budget', kind: 'number', hint: 'Drafts a budget for its cost line. It is approved in Budgets.' },
    { name: 'notes', label: 'Notes', kind: 'area', long: 2000 },
    {
        name: 'members', label: 'People on it', kind: 'lines', one: 'person', add: 'Add a person', hint: site ? 'They see this site. People who see every site need no place here.' : 'They see the project and log hours on it.',
        cols: [
            { name: 'employeeId', label: 'Person', kind: 'select', need: true, of: (line, f) => ({ options: choices(without(data.staff, f.members.map((m) => m.employeeId), line.employeeId)) }) },
            { name: 'role', label: 'Role', long: 60 },
            ...(!site && form.billing === 'time' && data.may.money ? [{ name: 'rate', label: 'Own rate an hour', kind: 'number' }] : []),
        ],
    },
    ...(site ? [] : [{
        name: 'milestones', label: 'Milestones', kind: 'lines', one: 'milestone', add: 'Add a milestone', keep: (m) => m.stays,
        cols: [{ name: 'name', label: 'What has to be done', wide: true, need: true }, { name: 'dueDay', label: 'Due', kind: 'date' }, ...(data.may.money || (!was && form.billing === 'milestones') ? [{ name: 'amount', label: 'Amount billed', kind: 'number' }] : [])],
    }]),
]

/** What a change of state asks for. */
export const statusForm = (p, to, path) => ({
    title: `${{ active: 'Make active', 'on hold': 'Put on hold', closed: 'Close', proposed: 'Back to proposed' }[to]}: ${p.name} (${p.projectNo})`, path, fixed: { id: p._id, to }, wide: false, danger: to === 'closed',
    label: { active: 'Make it active', 'on hold': 'Put it on hold', closed: 'Close it', proposed: 'Set it back' }[to],
    intro: to === 'closed' ? 'Nothing new can be charged to it. What was recorded stays, and it can be opened again.' : to === 'on hold' ? 'It stays in every list. People are told it is on hold.' : '',
    fields: ['closed', 'on hold'].includes(to) ? [whyField()] : [],
})
export const nextStates = (status) => ({ proposed: ['active', 'closed'], active: ['on hold', 'closed'], 'on hold': ['active', 'closed'], closed: ['active'] }[status] || [])
export const STATE_WORDS = { active: 'Make active', 'on hold': 'Put on hold', closed: 'Close' }
