import { qty } from '../Shared/modulePage'

export const METER = { km: 'km', hours: 'hours' }
export const KIND = { service: 'Service', repair: 'Repair', inspection: 'Inspection' }
export const JOB = { open: ['Open', ''], started: ['Started', 'warn'], done: ['Finished', 'good'], cancelled: ['Cancelled', ''] }
// [words, tone, order in the list]
export const DUE = { overdue: ['Overdue', 'bad', 0], soon: ['Due soon', 'warn', 1], ok: ['Not due yet', 'good', 2], stopped: ['Stopped', '', 3] }
export const titled = (row) => `${row.assetName} (${row.assetNo})`
export const everyWords = (p) => [p.months ? `Every ${p.months === 1 ? 'month' : `${p.months} months`}` : p.days ? `Every ${p.days} days` : '', p.meter ? `${p.months || p.days ? 'or e' : 'E'}very ${qty(p.everyMeter)} ${METER[p.meter]}` : ''].filter(Boolean).join(' ')
export const dueWords = (p) => (p.due.status === 'stopped' ? '-' : [p.due.day, p.due.at !== null ? `at ${qty(p.due.at)} ${METER[p.meter]}${p.due.left !== null ? ` (${p.due.left > 0 ? `${qty(p.due.left)} left` : `${qty(-p.due.left)} past`})` : ''}` : ''].filter(Boolean).join(' or '))
