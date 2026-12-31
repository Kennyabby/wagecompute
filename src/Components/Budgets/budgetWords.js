export const CONTROL = { none: 'Only shown in the reports', warn: 'A warning, and it can be saved', block: 'Stopped until someone approves more' }
export const REQUEST = { requested: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], rejected: ['Turned down', 'bad'], withdrawn: ['Withdrawn', ''] }
const STATES = { draft: ['Draft', ''], active: ['In force', 'good'], closed: ['Closed', ''], cancelled: ['Cancelled', ''] }
/** [words, tone]. A list row has nextStatus; an opened budget has next. */
export const stateOf = (b) => {
    const next = b.nextStatus || b.next?.status || ''
    if (next === 'requested') return ['Waiting for approval', 'warn']
    if (b.status === 'draft' && next === 'rejected') return ['Turned down', 'bad']
    return STATES[b.status] || [b.status, '']
}
