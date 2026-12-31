import { choices, plainChoices, Section, whyField } from '../Shared/moduleKit'
import { naira, qty } from '../Shared/modulePage'
import { firstOf, projectFields } from '../Projects/projectForm'

// The forms of the Sites page, each as what useAsk opens.

const boqOptions = (data, siteId) => choices(data.boq.filter((i) => i.siteId === siteId && !i.dropped), (i) => `${i.code ? `${i.code} ` : ''}${i.description}`)
export const forItem = (data, siteId, more = {}) => ({ name: 'boqId', label: 'For which item', kind: 'select', blank: 'Not against an item', options: boqOptions(data, siteId), hint: 'From the bill of quantities. The cost is compared with it.', ...more })
const openSites = (data) => data.sites.filter((s) => s.status !== 'closed')
export const siteField = (data) => ({ name: 'siteId', label: 'Site', kind: 'select', need: true, options: choices(openSites(data), (s) => `${s.name} (${s.projectNo})`), also: () => ({ boqId: '' }) })
const day = (data, label = 'Day') => ({ name: 'day', label, kind: 'date', need: true, max: data.today })
const productCols = (data, more = []) => [{ name: 'productId', label: 'Product', kind: 'select', need: true, options: choices(data.products) }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true, of: (l) => ({ label: `Quantity${l.productId ? `, ${data.products.find((p) => p.id === l.productId)?.unit || 'units'}` : ''}` }) }, ...more]
const goodsOn = (data, site) => data.stock.filter((x) => x.location === site?.site.location)

export const siteForm = (data, was) => ({
    title: was ? `Change ${was.projectNo}` : 'New site', label: was ? 'Save the changes' : 'Save the site', path: 'save',
    first: { ...firstOf(was, data.today), ...(was ? { ...was.site } : { place: 'new', retentionPercent: data.settings.retentionPercent, recoveryPercent: data.settings.recoveryPercent }) },
    body: ({ place, ...f }) => ({ ...f, newLocation: place === 'new' ? f.newLocation : '' }),
    fields: (form) => {
        const [main, notes, lists] = [projectFields(data, { was, kind: 'site', site: true })(form).filter(Boolean)].flatMap((l) => [l.slice(0, 5), l.filter((f) => f.name === 'notes'), l.filter((f) => f.kind === 'lines')])
        return [
            ...main, { name: 'address', label: 'Address', wide: true, long: 300 },
            was ? null : { name: 'place', label: 'Stock on site is kept in', kind: 'select', blank: false, options: [['new', 'A new location for this site'], ['have', 'A location we have already']] },
            was ? null : form.place === 'new' ? { name: 'newLocation', label: 'Name of the location', need: true, long: 60 } : { name: 'location', label: 'Location', kind: 'select', need: true, options: plainChoices(data.places) },
            { name: 'retentionPercent', label: 'Retention the client holds, percent', kind: 'number', max: 50, need: true }, { name: 'recoveryPercent', label: 'Of each certificate, repays the advance, percent', kind: 'number', max: 100, need: true },
            ...notes, ...lists,
        ]
    },
})

const PASTE = ['code', 'section', 'description', 'unit', 'quantity', 'costRate', 'rate']
export const boqForm = (data, site) => ({
    title: `Bill of quantities, ${site.name}`, label: 'Save the bill of quantities', path: 'boq/save', fixed: { siteId: site._id },
    first: { items: data.boq.filter((i) => i.siteId === site._id && !i.dropped).map((i) => ({ id: i._id, ...Object.fromEntries(PASTE.map((k) => [k, i[k]])) })) },
    body: ({ items }) => ({ items }),
    fields: (form) => [
        {
            name: 'paste', label: 'Paste rows from Excel', kind: 'area', long: 500000, hint: 'Columns in this order: code, section, description, unit, quantity, our cost for one, the rate billed for one.',
            also: (v) => (v.includes('\t') ? { paste: '', items: [...form.items, ...v.split(/\r?\n/).filter((r) => r.trim()).slice(0, 1000).map((r, n) => { const c = r.split('\t'); return { at: `${Date.now()}${n}`, ...Object.fromEntries(PASTE.map((k, i) => [k, i > 3 ? (c[i] || '').replace(/[^\d.-]/g, '') : (c[i] || '').trim()])) } })] } : {}),
        },
        { name: 'items', label: `Items (${form.items.length}), ${naira(form.items.reduce((n, i) => n + (Number(i.quantity) || 0) * (Number(i.rate) || 0), 0))} billed, ${naira(form.items.reduce((n, i) => n + (Number(i.quantity) || 0) * (Number(i.costRate) || 0), 0))} our cost`, kind: 'lines', one: 'item', add: 'Add an item', cols: [{ name: 'description', label: 'Description', wide: true, need: true, long: 300 }, { name: 'code', label: 'Code', long: 30 }, { name: 'section', label: 'Section', long: 80 }, { name: 'unit', label: 'Unit', long: 20 }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true }, { name: 'costRate', label: 'Our cost', kind: 'number' }, { name: 'rate', label: 'Rate billed', kind: 'number' }] },
    ],
})

export const requisitionForm = (data, siteId) => ({
    title: 'Ask for materials', label: 'Send the requisition', path: 'requisitions/save', first: { siteId, neededBy: data.today, lines: [{}] },
    fields: (form) => [siteField(data), { name: 'neededBy', label: 'Needed by', kind: 'date', need: true, min: data.today }, forItem(data, form.siteId), { name: 'note', label: 'Note', kind: 'area' }, { name: 'lines', label: 'Materials', kind: 'lines', one: 'product', add: 'Add a product', cols: productCols(data) }],
})
export const issueForm = (data, req) => ({
    title: `Send materials for ${req.reqNo}`, label: 'Send them', path: 'requisitions/issue', fixed: { id: req._id }, intro: `They move to ${req.location} at what they cost. They count as the cost of the site when they are used.`,
    first: { day: data.today, lines: req.lines.filter((l) => l.quantity - l.issued > 0.0001).map((l) => ({ productId: l.productId, quantity: Math.round((l.quantity - l.issued) * 1e4) / 1e4, location: data.places.find((p) => p !== req.location) || '' })) },
    fields: [day(data), { name: 'lines', label: 'What is sent', kind: 'lines', one: 'product', add: 'Add a line', hint: 'Take off what is not going now. The rest can follow later.', cols: [{ name: 'productId', label: 'Product', kind: 'select', need: true, options: choices(req.lines.map((l) => ({ id: l.productId, name: l.name }))) }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true }, { name: 'location', label: 'From', kind: 'select', need: true, options: plainChoices(data.places.filter((p) => p !== req.location)) }] }],
})
export const materialForm = (data, siteId) => ({
    title: 'Record materials used', label: 'Save what was used', path: 'materials/use', first: { siteId, day: data.today, lines: [{}] },
    fields: (form) => { const here = goodsOn(data, data.sites.find((s) => s._id === form.siteId)); return [siteField(data), day(data), forItem(data, form.siteId), { name: 'note', label: 'Note', kind: 'area', long: 300 }, { name: 'lines', label: 'Materials used', kind: 'lines', one: 'product', add: 'Add a product', hint: form.siteId && !here.length ? 'Nothing is in stock on this site. Send materials to it by requisition first.' : '', cols: [{ name: 'productId', label: 'Product', kind: 'select', need: true, options: here.map((x) => [x.productId, `${x.name}, ${qty(x.quantity)} on site`]) }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true }] }] },
})
export const returnForm = (data, siteId) => ({
    title: 'Send materials back', label: 'Send them back', path: 'materials/return', first: { siteId, day: data.today, lines: [{}] },
    fields: (form) => { const site = data.sites.find((s) => s._id === form.siteId); return [{ ...siteField(data), options: choices(data.sites, (s) => `${s.name} (${s.projectNo})`) }, { name: 'to', label: 'Back to', kind: 'select', need: true, options: plainChoices(data.places.filter((p) => p !== site?.site.location)) }, day(data), { name: 'note', label: 'Note', kind: 'area', long: 300 }, { name: 'lines', label: 'Materials', kind: 'lines', one: 'product', add: 'Add a product', cols: [{ name: 'productId', label: 'Product', kind: 'select', need: true, options: goodsOn(data, site).map((x) => [x.productId, `${x.name}, ${qty(x.quantity)} on site`]) }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true }] }] },
})

const sheetOf = (data, siteId, on) => data.crew.find((s) => s.siteId === siteId && s.day === on)
const crewFirst = (data, siteId, on) => {
    const sheet = sheetOf(data, siteId, on)
    const like = sheet || data.crew.find((s) => s.siteId === siteId) // the last day's crew, to change from
    return { siteId, day: on, savedAt: sheet?.savedAt || 0, crew: (like?.crew || []).map((c) => ({ id: c.employeeId, employeeId: c.employeeId, days: c.days, hours: c.hours || '', boqId: c.boqId, work: c.work })) }
}
export const crewForm = (data, siteId, on = data.today) => ({
    title: 'Crew for a day', label: 'Save the crew', path: 'crew/save', first: crewFirst(data, siteId, on),
    fields: (form, set) => {
        const sheet = sheetOf(data, form.siteId, form.day)
        return [
            { ...siteField(data), also: (v, f) => crewFirst(data, v, f.day) }, { ...day(data), also: (v, f) => crewFirst(data, f.siteId, v) },
            { name: 'state', kind: 'node', node: <p className='ux-note'>{sheet?.batchId ? 'This day went to payroll already, so it cannot change here.' : sheet ? 'This day is saved. Change it and save again.' : form.crew.length ? 'Filled from the last sheet of this site. Change what is different.' : 'Add who worked. One person can be on two sites in a day, up to one day in all.'}</p> },
            { name: 'crew', label: `Crew (${form.crew.length})`, kind: 'lines', one: 'person', add: 'Add a person', first: { days: 1, hours: 8 }, cols: [{ name: 'employeeId', label: 'Person', kind: 'select', need: true, options: choices(data.staff || []) }, { name: 'days', label: 'Day worked', kind: 'select', blank: false, options: [[1, 'Full day'], [0.75, 'Three quarters'], [0.5, 'Half day'], [0.25, 'A quarter']] }, { name: 'hours', label: 'Hours', kind: 'number', max: 24 }, { ...forItem(data, form.siteId), hint: undefined }, { name: 'work', label: 'Work done' }] },
        ]
    },
    check: (f) => (sheetOf(data, f.siteId, f.day)?.batchId ? 'Correct days that went to payroll in Attendance.' : ''),
})
export const plantForm = (data, siteId) => ({
    title: 'Record plant on site', label: 'Save the hours', path: 'plant/save', first: { siteId, day: data.today },
    fields: (form) => {
        const site = data.sites.find((s) => s._id === form.siteId)
        const here = (data.custody || []).filter((c) => c.holder.name === site?.name || c.holder.name === site?.site.location).map((c) => c.assetId)
        const list = [...(data.assets || [])].sort((a, b) => here.includes(b.id) - here.includes(a.id))
        const last = data.plant.find((p) => p.assetId === form.assetId && p.rate)
        return [siteField(data), { name: 'assetId', label: 'Machine or equipment', kind: 'select', need: true, options: choices(list, (a) => `${a.name} (${a.no})${here.includes(a.id) ? ', on this site' : ''}`) }, day(data), { name: 'hours', label: 'Hours worked', kind: 'number', need: true, max: 24 }, data.may.manage ? { name: 'rate', label: 'Charge for an hour', kind: 'number', hint: last ? `Empty uses the last one, ${naira(last.rate)}.` : 'What the site is charged for it.' } : null, { name: 'meter', label: 'Hour meter reads', kind: 'number', hint: 'Optional. It goes into Asset care.' }, { name: 'operator', label: 'Operator' }, forItem(data, form.siteId), { name: 'note', label: 'Note', kind: 'area', long: 300 }]
    },
})
export const diaryForm = (data, siteId) => ({
    title: 'Write the site diary', label: 'Save the diary', path: 'diary/save', first: { siteId, day: data.today, photos: [] }, folder: 'Site diary', collection: 'SiteDiary',
    fields: [siteField(data), day(data), { name: 'weather', label: 'Weather', kind: 'select', blank: 'Not noted', options: plainChoices(data.weather) }, { name: 'visitors', label: 'Visitors', long: 500 }, { name: 'note', label: 'What happened', kind: 'area', need: true, long: 4000 }, { name: 'delays', label: 'Delays and why', kind: 'area', long: 1000 }, { name: 'photos', label: 'Photos', kind: 'photos', hint: 'Up to 10.' }],
})
export const contractForm = (data, siteId, was) => ({
    title: was ? `Change ${was.contractNo}` : 'New subcontract', label: 'Save the subcontract', path: 'contracts/save', fixed: was ? { id: was._id } : {},
    first: was ? { siteId: was.siteId, work: was.work, startDay: was.startDay, endDay: was.endDay, retentionPercent: was.retentionPercent, recoveryPercent: was.recoveryPercent, lines: was.lines.map((l) => ({ ...l, stays: !!was.state.measured[l.id] })) } : { siteId, startDay: data.today, retentionPercent: data.settings.retentionPercent, recoveryPercent: data.settings.recoveryPercent, lines: [{}] },
    fields: (form) => [
        ...(was ? [] : [siteField(data), { name: 'vendorId', label: 'Subcontractor', kind: 'select', need: true, options: choices(data.vendors, (v) => `${v.name}${v.no ? ` (${v.no})` : ''}`), hint: 'From Customers and Vendors.' }]),
        { name: 'work', label: 'Work agreed', need: true, long: 200, wide: true }, { name: 'startDay', label: 'Starts', kind: 'date', need: true }, { name: 'endDay', label: 'Ends', kind: 'date', min: form.startDay },
        { name: 'retentionPercent', label: 'Retention we hold, percent', kind: 'number', max: 50, need: true }, { name: 'recoveryPercent', label: 'Of each measure, repays the advance, percent', kind: 'number', max: 100, need: true },
        { name: 'lines', label: `Work and rates, ${naira(form.lines.reduce((n, l) => n + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0))} in all`, kind: 'lines', one: 'line', add: 'Add a line', keep: (l) => l.stays, cols: [{ name: 'description', label: 'Work', wide: true, need: true, long: 200 }, { name: 'unit', label: 'Unit', long: 20 }, { name: 'quantity', label: 'Quantity', kind: 'number', need: true }, { name: 'rate', label: 'Rate', kind: 'number', need: true }, { ...forItem(data, form.siteId), hint: undefined }] },
    ],
})

/** What a measure or a certificate comes to, worked out as the server does. */
const comes = ({ lines, had, extras = [], retentionPercent, recoveryPercent, advanceLeft, recovered }) => {
    const two = (n) => Math.round(n * 100) / 100
    const gross = two(lines.reduce((n, l) => n + (l.toDate === '' || l.toDate === undefined ? 0 : two(Math.max(0, Number(l.toDate) - (had[l.key] || 0)) * l.rate)), 0) + extras.reduce((n, x) => n + (Number(x.amount) || 0), 0))
    const retention = two((gross * retentionPercent) / 100)
    const back = recovered === '' || recovered === undefined ? Math.min(two((gross * recoveryPercent) / 100), Math.max(0, advanceLeft)) : Number(recovered)
    return { gross, retention, back, net: two(gross - retention - back) }
}
const Sum = ({ of, words }) => <Section title='What it comes to' heads={['', ['Amount']]} rows={[['Work since the last one', of.gross], ['Retention held', -of.retention], ['Advance repaid', -of.back], [words, of.net]].map(([k, v]) => ({ key: k, cells: [k, [naira(v)]] }))} />
const toDate = (unitOf) => [{ name: 'words', label: 'Work', of: (l) => ({ words: <span>{l.label}<span className='mp-sub'>{`${qty(l.had)} of ${qty(l.quantity)} ${unitOf(l)} so far, at ${naira(l.rate)}`}</span></span> }) }, { name: 'toDate', label: 'Done in all, to date', kind: 'number', of: (l) => ({ min: l.had, max: l.quantity }) }]

export const measureForm = (data, c) => ({
    title: `Measure work on ${c.contractNo}`, label: 'Post the bill', path: 'contracts/bill', fixed: { id: c._id, kind: 'measure' }, intro: `Posts a vendor bill to ${c.vendorName} for the work done since the last measure.`,
    first: { day: data.today, recovered: '', lines: c.lines.map((l) => ({ id: l.id, lineId: l.id, label: l.description, unit: l.unit, quantity: l.quantity, rate: l.rate, had: c.state.measured[l.id] || 0, toDate: '' })) },
    body: (f) => ({ ...f, lines: f.lines.map((l) => ({ lineId: l.lineId, toDate: l.toDate })) }),
    fields: (form) => [day(data, 'Bill date'), { name: 'vendorInvoiceNo', label: 'Their invoice number', long: 60 }, c.state.advanceLeft > 0 ? { name: 'recovered', label: 'Advance repaid', kind: 'number', max: c.state.advanceLeft, hint: `${naira(c.state.advanceLeft)} is still out. Empty takes ${c.recoveryPercent}%.` } : null, { name: 'note', label: 'Note', kind: 'area' }, { name: 'lines', label: 'Work done', kind: 'lines', fixed: true, cols: toDate((l) => l.unit) }, { name: 'sum', kind: 'node', node: <Sum words='To pay now' of={comes({ lines: form.lines.map((l) => ({ ...l, key: l.lineId })), had: c.state.measured, retentionPercent: c.retentionPercent, recoveryPercent: c.recoveryPercent, advanceLeft: c.state.advanceLeft, recovered: form.recovered })} /> }],
})
export const payContractForm = (data, c, kind) => ({
    title: kind === 'advance' ? `Pay an advance on ${c.contractNo}` : `Release retention on ${c.contractNo}`, label: 'Post the bill', path: 'contracts/bill', fixed: { id: c._id, kind }, first: { day: data.today, amount: kind === 'release' ? c.state.held : '' },
    intro: kind === 'advance' ? 'Posts a vendor bill. The advance is taken off later measures. It is not a cost of the site until the work is done.' : `${naira(c.state.held)} is held. Releasing it posts a vendor bill to pay.`,
    fields: [{ name: 'amount', label: 'Amount', kind: 'number', need: true, max: kind === 'release' ? c.state.held : undefined }, day(data, 'Bill date'), { name: 'vendorInvoiceNo', label: 'Their invoice number', long: 60 }, { name: 'note', label: 'Note', kind: 'area' }],
})
export const certificateForm = (data, site) => ({
    title: `Certificate for ${site.name}`, label: 'Post the invoice', path: 'valuations/make', fixed: { siteId: site._id, kind: 'valuation' }, intro: `Posts an invoice to ${site.customerName} for the work certified since the last certificate.`,
    first: { day: data.today, recovered: '', extras: [], lines: data.boq.filter((i) => i.siteId === site._id && !i.dropped && i.quantity > 0).map((i) => ({ id: i._id, boqId: i._id, label: `${i.code ? `${i.code} ` : ''}${i.description}`, unit: i.unit, quantity: i.quantity, rate: i.rate, had: site.state.certified[i._id] || 0, toDate: '' })) },
    body: (f) => ({ ...f, lines: f.lines.map((l) => ({ boqId: l.boqId, toDate: l.toDate })) }),
    fields: (form) => [day(data, 'Invoice date'), { name: 'dueDays', label: 'Days to pay', kind: 'number', hint: 'Empty follows the client’s terms.' }, { name: 'taxPercent', label: 'Tax, percent', kind: 'number', max: 100, hint: 'Added to the work before retention.' }, { name: 'certifiedBy', label: 'Certified by' }, site.state.advanceLeft > 0 ? { name: 'recovered', label: 'Advance repaid', kind: 'number', max: site.state.advanceLeft, hint: `${naira(site.state.advanceLeft)} is still out. Empty takes ${site.site.recoveryPercent}%.` } : null, { name: 'note', label: 'Note', kind: 'area' }, { name: 'lines', label: 'Work certified', kind: 'lines', fixed: true, hint: form.lines.length ? '' : 'Write the bill of quantities first, or bill it as extra work below.', cols: toDate((l) => l.unit) }, { name: 'extras', label: 'Extra work outside the bill of quantities', kind: 'lines', one: 'extra', add: 'Add extra work', cols: [{ name: 'description', label: 'Work', wide: true, need: true, long: 200 }, { name: 'amount', label: 'Amount', kind: 'number', need: true }] }, { name: 'sum', kind: 'node', node: <Sum words='Due now, before tax' of={comes({ lines: form.lines.map((l) => ({ ...l, key: l.boqId })), had: site.state.certified, extras: form.extras, retentionPercent: site.site.retentionPercent, recoveryPercent: site.site.recoveryPercent, advanceLeft: site.state.advanceLeft, recovered: form.recovered })} /> }],
})
export const billClientForm = (data, site, kind) => ({
    title: kind === 'advance' ? `Bill an advance on ${site.name}` : `Bill the retention on ${site.name}`, label: 'Post the invoice', path: 'valuations/make', fixed: { siteId: site._id, kind }, first: { day: data.today, amount: kind === 'release' ? site.state.held : '' },
    intro: kind === 'advance' ? 'The advance is taken off later certificates. It is not income until the work is certified.' : `${site.customerName} holds ${naira(site.state.held)}. Bill what is due back.`,
    fields: [{ name: 'amount', label: 'Amount', kind: 'number', need: true, max: kind === 'release' ? site.state.held : undefined }, day(data, 'Invoice date'), { name: 'dueDays', label: 'Days to pay', kind: 'number', hint: 'Empty follows the client’s terms.' }, { name: 'note', label: 'Note', kind: 'area' }],
})
export const settingsForm = (data) => ({ title: 'Site settings', label: 'Save the settings', path: 'settings/save', first: { ...data.settings }, fields: [{ name: 'retentionPercent', label: 'Usual retention, percent', kind: 'number', max: 50, need: true }, { name: 'recoveryPercent', label: 'Usual advance recovery, percent', kind: 'number', max: 100, need: true }, { name: 'needsApproval', kind: 'tick', label: 'Requisitions need approval', hint: 'Untick to let a requisition go straight to the store.' }] })
export const undoForm = (title, path, id, today, intro) => ({ title, path, fixed: { id }, label: 'Take it back', danger: true, wide: false, intro, first: { day: today }, fields: [{ name: 'day', label: 'Correct it on', kind: 'date', need: true, max: today }, whyField()] })
