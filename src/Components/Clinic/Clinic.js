import { useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Notice, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, qty, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { choices, Loaded, ModuleTabs, Open, Panel, plainChoices, Reports, Section, Sub, useAnswer, useAsk, whyField } from '../Shared/moduleKit'
import { printPaper } from '../../utils/paperPdf'
import { PrescriptionPanel, RecordPanel, TestPanel } from './records'
import AccessLog from './AccessLog'

/**
 * Clinic: patients, visits, pharmacy, laboratory, wards, billing and claims.
 * Nothing clinical is in what this page loads. A record, a prescription or a
 * test opens through its own request, which the server logs
 * (wageserver Clinic/clinic.js and records.js here).
 */
const VISIT = { open: ['Here now', 'warn'], billed: ['Billed', 'good'] }
const RX = { sent: ['With the pharmacy', 'warn'], part: ['Part given', 'warn'], dispensed: ['Given', 'good'], cancelled: ['Cancelled', ''] }
const TEST = { requested: ['Waiting', 'warn'], done: ['Done', 'good'], cancelled: ['Cancelled', ''] }
const BOOKED = { booked: ['Booked', 'warn'], arrived: ['Arrived', 'good'], missed: ['Missed', 'bad'], cancelled: ['Cancelled', ''] }
const CLAIM = { draft: ['Not sent yet', 'warn'], sent: ['Sent', 'warn'], answered: ['Answered', 'warn'], settled: ['Settled', 'good'], withdrawn: ['Withdrawn', ''] }
const TYPES = [['outpatient', 'Outpatient'], ['emergency', 'Emergency']]
const KINDS = { consultation: 'Consultation', laboratory: 'Laboratory', imaging: 'Imaging', procedure: 'Procedure', other: 'Other' }
const tagOf = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const titled = (s) => s[0].toUpperCase() + s.slice(1)
const payerWords = (p) => (!p || p.kind === 'self' ? 'The patient' : `${p.name}${p.memberNo ? `, member ${p.memberNo}` : ''}`)

const VisitMoney = ({ page, visit, link, ask }) => {
    const { data } = page
    const { may } = data
    const from = useAnswer(page, 'visits/account', { id: visit._id }, data)
    const print = (a) => printPaper({
        title: a.visit.status === 'open' ? 'Bill so far' : 'Bill', no: a.visit.visitNo, company: page.companyInfo, facts: [['Patient', a.patient], ['Visit', `${titled(a.visit.type)}, ${a.visit.day}`], ['Paid by', payerWords(a.visit.payer)], ['Approval code', a.visit.approvalCode], ['Invoice', a.visit.invoiceNo], ['Folio', a.folio.folioNo]],
        tables: [{ heads: ['Day', 'For', ['How many'], ['Each'], ['Amount']], rows: a.charges.filter((c) => c.status === 'posted').map((c) => [c.day, c.description, qty(c.quantity), naira(c.price), naira(c.amount)]) }],
        sums: [['Total', naira(a.share.total)], ...(a.share.payer ? [[a.visit.payer.name, naira(a.share.payer)]] : []), ['Patient’s part', naira(a.share.patient)], ['Left on the folio', naira(a.folio.balance)]],
    })
    return (
        <Loaded from={from} label='Loading the charges'>{(a) => (
            <>
                <Section title='Charges' heads={['Charge', 'Day', 'For', 'Department', ['How many'], ['Amount'], '']} rows={a.charges.map((c) => ({ key: c._id, void: c.status === 'reversed', cells: [c.chargeNo, c.day, <Sub under={[c.ref, c.covered === false ? 'Not covered by the scheme' : ''].filter(Boolean).join('. ')}>{c.description}</Sub>, c.department, [qty(c.quantity)], [naira(c.amount)], c.status === 'reversed' ? 'Taken back' : may.manage && a.visit.status === 'open' && c.kind !== 'drug' ? <Button small onClick={() => ask({ title: `Take back ${c.chargeNo}`, label: 'Take it back', danger: true, wide: false, path: 'charges/reverse', fixed: { id: c._id }, fields: [whyField()] })}>Take back</Button> : ''] }))}>
                    {a.charges.length ? null : <p className='ux-note'>Nothing is charged yet.</p>}
                </Section>
                <Facts rows={[['Total', naira(a.share.total)], ...(a.share.payer ? [[`${a.visit.payer.name} pays`, naira(a.share.payer)], ['The patient pays', naira(a.share.patient)]] : []), ['Left on the folio', <strong>{naira(a.folio.balance)}</strong>], ['Folio', link('folios', { folio: a.folio.folioNo }, a.folio.folioNo)]]} />
                {a.lines.filter((l) => l.type === 'settlement').length ? <Section title='Payments' heads={['Day', 'How', ['Amount']]} rows={a.lines.filter((l) => l.type === 'settlement').map((l) => ({ key: l._id, void: l.corrected, cells: [l.postingDate, l.payments.map((p) => `${p.payPoint}${p.receipt ? ` ${p.receipt}` : ''}`).join(', '), [naira(-l.amount)]] }))} /> : null}
                <div><Button small onClick={() => print(a)}><IoDownloadOutline /> Print the bill</Button></div>
            </>
        )}</Loaded>
    )
}

const Clinic = () => {
    const page = useModulePage('clinic', 'Clinic')
    const { data, who, link, expected } = page
    const { asked, from, back } = useAskedFor('open')
    const [at, setAt] = useKept('open', null)
    // Not kept with the page: coming back must not open a patient's record by itself.
    const [record, setRecord] = useState(null)
    const [ask, form] = useAsk(page)
    const may = data?.may || {}
    const LISTS = data ? { patient: [data.patients, 'patientNo'], visit: [data.visits, 'visitNo'], claim: [data.claims, 'claimNo'] } : {}
    useEffect(() => {
        const hit = asked && Object.entries(LISTS).map(([kind, [list, no]]) => [kind, list.find((x) => [x._id, x[no], x.invoiceNo, x.folioNo].includes(asked))]).find(([, x]) => x)
        if (hit) setAt({ kind: hit[0], id: hit[1]._id })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])
    const open = at && LISTS[at.kind]?.[0].find((x) => x._id === at.id)
    const close = () => setAt(null)
    const button = (kind, id, words) => (LISTS[kind][0].some((x) => x._id === id) ? <Open onClick={() => setAt({ kind, id })}>{words}</Open> : words || '-')
    const patient = (r) => button('patient', r.patientId, r.patient)
    const visitButton = (r) => button('visit', r.visitId, r.visitNo)
    const day = (label = 'Day', more = {}) => ({ name: 'day', label, kind: 'date', need: true, max: data.today, ...more })
    const patientOptions = () => choices(data.patients, (p) => `${p.name} (${p.patientNo})`)
    const hereNow = () => data.visits.filter((v) => v.status === 'open')
    const visitOptions = () => choices(hereNow(), (v) => `${v.patient}, ${v.visitNo}`)
    const services = (...kinds) => data.services.filter((s) => s.active && (!kinds.length || kinds.includes(s.kind)))
    const serviceOptions = (...kinds) => services(...kinds).map((s) => [s._id, `${s.name}, ${naira(s.price)}`])
    const goods = () => choices(data.products)
    const departments = data ? [...new Set([...data.services.map((s) => s.department), data.settings.pharmacyDepartment, data.settings.bedDepartment, ...data.uses.map((u) => u.department)].filter(Boolean))] : []
    const departmentField = () => ({ name: 'department', label: 'Department', need: true, long: 60, hint: departments.length ? `Such as ${departments.slice(0, 4).join(', ')}` : 'Such as Outpatient' })
    const payerFields = (f) => [
        { name: 'payerKind', label: 'Who pays', kind: 'select', blank: false, options: [['self', 'The patient'], ['company', 'A company'], ['scheme', 'A health scheme']], also: () => ({ payerId: '' }) },
        f.payerKind === 'company' ? { name: 'payerId', label: 'Company', kind: 'select', need: true, options: choices(data.customers, (c) => `${c.name}${c.no ? ` (${c.no})` : ''}`) } : null,
        f.payerKind === 'scheme' ? { name: 'payerId', label: 'Scheme', kind: 'select', need: true, options: choices(data.schemes.filter((s) => s.active !== false), (s) => s.name) } : null,
        ['company', 'scheme'].includes(f.payerKind) ? { name: 'memberNo', label: f.payerKind === 'scheme' ? 'Member number' : 'Staff number', need: f.payerKind === 'scheme', long: 60 } : null,
    ]
    const payerFirst = (p) => ({ payerKind: p?.kind || 'self', payerId: p?.id || '', memberNo: p?.memberNo || '' })

    // ---------- forms ----------
    const writePatient = (was) => ask({
        title: was ? `Change ${was.name}` : 'Register a patient', label: was ? 'Save the patient' : 'Register', path: 'patients/save', fixed: was ? { id: was._id } : {},
        first: was ? { ...was, kinName: was.nextOfKin?.name, kinPhone: was.nextOfKin?.phone, kinRelation: was.nextOfKin?.relation, ...payerFirst(was.payer) } : { day: data.today, payerKind: 'self' },
        body: (f) => Object.fromEntries(['firstName', 'lastName', 'gender', 'birthDay', 'phone', 'email', 'address', 'kinName', 'kinPhone', 'kinRelation', 'payerKind', 'payerId', 'memberNo', 'day', 'consent', 'consentBy', 'another'].map((k) => [k, f[k]])),
        fields: (f) => [
            { name: 'firstName', label: 'First name', need: true, long: 60 }, { name: 'lastName', label: 'Surname', need: true, long: 60 }, { name: 'gender', label: 'Gender', kind: 'select', options: plainChoices(['Female', 'Male']) }, { name: 'birthDay', label: 'Date of birth', kind: 'date', need: true, max: data.today },
            { name: 'phone', label: 'Phone', long: 40 }, { name: 'email', label: 'Email' }, { name: 'kinName', label: 'Next of kin', need: true }, { name: 'kinPhone', label: 'Their phone', need: true, long: 40 }, { name: 'kinRelation', label: 'Their relation', long: 40 },
            ...payerFields(f), was ? null : day('Registered on'), { name: 'address', label: 'Address', kind: 'area', long: 400 },
            ...(was ? [] : [
                { name: 'consentWords', kind: 'node', node: <fieldset className='mp-box'><legend>Consent</legend><p>{data.settings.consentText}</p></fieldset> },
                { name: 'consent', label: 'They have read this, or had it read to them, and they agree', kind: 'tick' }, { name: 'consentBy', label: 'Agreed by', hint: 'If someone else answers for the patient, such as a parent.' },
                { name: 'another', label: 'Another patient has the same name and birthday, and this is not them', kind: 'tick' },
            ]),
        ],
        onDone: (r) => setAt({ kind: 'patient', id: r.id }),
    })
    const book = (was, patientId = '') => ask({
        title: was ? `Move the appointment of ${was.patient}` : 'Book an appointment', label: 'Save the appointment', path: 'appointments/save', fixed: was ? { id: was._id } : {}, first: was ? { day: was.day, time: was.time, doctorId: was.doctorId, note: was.note } : { patientId, day: data.today, time: '09:00' },
        fields: [was ? null : { name: 'patientId', label: 'Patient', kind: 'select', need: true, options: patientOptions() }, { name: 'day', label: 'Day', kind: 'date', need: true }, { name: 'time', label: 'Time', need: true, long: 5, hint: 'Such as 09:30' }, { name: 'doctorId', label: 'Who they will see', kind: 'select', need: true, options: choices(data.staff) }, { name: 'note', label: 'Note for the front desk', wide: true, long: 200, hint: 'Nothing about their health. That goes in the clinical record.' }],
    })
    const checkIn = (patientId = '', appointment = null) => ask({
        title: 'Check a patient in', label: 'Check in', path: 'visits/open', fixed: appointment ? { appointmentId: appointment._id } : {}, first: { patientId, day: data.today, type: 'outpatient', serviceId: services('consultation')[0]?._id || '', ...payerFirst(data.patients.find((p) => p._id === (appointment?.patientId || patientId))?.payer) },
        fields: (f) => [
            appointment ? { name: 'patientWords', kind: 'node', node: <p>{appointment.patient}</p> } : { name: 'patientId', label: 'Patient', kind: 'select', need: true, options: patientOptions(), also: (v) => payerFirst(data.patients.find((p) => p._id === v)?.payer) },
            { name: 'type', label: 'Visit', kind: 'select', blank: false, options: TYPES }, { name: 'serviceId', label: 'Charge for', kind: 'select', blank: 'Nothing yet', options: serviceOptions('consultation', 'procedure', 'other') }, day('Arrived on'), ...payerFields(f), f.payerKind === 'scheme' ? { name: 'approvalCode', label: 'Approval code', long: 60, hint: 'It can be added when the visit is billed.' } : null,
        ],
        onDone: (r) => setAt({ kind: 'visit', id: r.id }),
    })
    const addCharge = (v) => ask({ title: `Charge ${v.visitNo}`, label: 'Add the charge', path: 'charges/add', wide: false, fixed: { visitId: v._id }, first: { quantity: 1, day: data.today }, fields: [{ name: 'serviceId', label: 'Service', kind: 'select', need: true, options: serviceOptions() }, { name: 'quantity', label: 'How many', kind: 'number', need: true }, day()] })
    const billVisit = (v) => ask({ title: `Bill ${v.visitNo}`, label: 'Bill the visit', path: 'visits/bill', wide: false, fixed: { id: v._id }, first: { day: data.today, approvalCode: v.approvalCode }, intro: v.payer?.kind === 'self' ? 'No more charges can be added after this. The patient then pays what is owed.' : `No more charges can be added after this. An invoice goes to ${v.payer?.name} for their part.`, fields: [day('Dated'), v.payer?.kind === 'scheme' ? { name: 'approvalCode', label: 'Approval code', need: !!v.payer.needsCode, long: 60 } : null] })
    const takePayment = (v) => ask({ title: `Payment for ${v.visitNo}`, label: 'Save the payment', path: 'visits/pay', wide: false, fixed: { id: v._id }, first: { day: data.today, amount: v.balance > 0 ? v.balance : '' }, fields: (f) => [{ name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'method', label: 'Paid by', kind: 'select', need: true, options: plainChoices(data.methods) }, { name: 'reference', label: 'Receipt or reference', long: 80, need: !!f.method && f.method.toLowerCase() !== 'cash' }, day('Paid on')] })
    const admit = (visitId = '') => ask({ title: 'Admit a patient', label: 'Admit', path: 'admissions/admit', wide: false, first: { visitId, day: data.today }, fields: [{ name: 'visitId', label: 'Patient', kind: 'select', need: true, options: visitOptions().filter(([id]) => !inBed(id)) }, { name: 'bedId', label: 'Bed', kind: 'select', need: true, options: freeBeds() }, day('Admitted on')] })
    const live = (data?.admissions || []).filter((a) => !a.dischargedDay)
    const inBed = (visitId) => live.find((a) => a.visitId === visitId)
    const freeBeds = () => data.beds.filter((b) => b.active && !live.some((a) => a.liveBed === b._id)).map((b) => [b._id, `${b.ward}, ${b.name}, ${naira(b.rate)} a night`])
    const writeService = (was) => ask({ title: was ? `Change ${was.name}` : 'Add a service', label: 'Save the service', path: 'services/save', fixed: was ? { id: was._id } : {}, first: was ? { name: was.name, kind: was.kind, department: was.department, price: was.price, active: was.active } : { kind: 'consultation', active: true }, fields: [{ name: 'name', label: 'Service', need: true, long: 100 }, { name: 'kind', label: 'Kind', kind: 'select', blank: false, options: Object.entries(KINDS) }, departmentField(), { name: 'price', label: 'Price', kind: 'number', need: true }, { name: 'active', label: 'Offered now', kind: 'tick' }] })
    const writeScheme = (was) => ask({
        title: was ? `Change ${was.name}` : 'Add a scheme', label: 'Save the scheme', path: 'schemes/save', fixed: was ? { id: was._id } : {}, first: was ? { name: was.name, customerId: was.customerId, copayPercent: was.copayPercent, needsCode: was.needsCode, active: was.active, tariff: was.tariff.map((t, i) => ({ ...t, id: i + 1 })), excluded: was.excluded } : { copayPercent: 10, needsCode: true, active: true, tariff: [], excluded: [] },
        fields: [{ name: 'name', label: 'Scheme', need: true, long: 100 }, { name: 'customerId', label: 'Claims are billed to', kind: 'select', need: true, options: choices(data.customers, (c) => `${c.name}${c.no ? ` (${c.no})` : ''}`), hint: 'A customer in Customers and Vendors.' }, { name: 'copayPercent', label: 'Patient pays, percent', kind: 'number', max: 100 }, { name: 'needsCode', label: 'Every visit needs an approval code', kind: 'tick' }, { name: 'tariff', label: 'Agreed prices', kind: 'lines', one: 'price', add: 'Add an agreed price', hint: 'Anything not listed is billed at your own price.', cols: [{ name: 'serviceId', label: 'Service', kind: 'select', options: serviceOptions() }, { name: 'price', label: 'Agreed price', kind: 'number' }] }, { name: 'excluded', label: 'Not covered, so the patient pays', kind: 'many', options: serviceOptions() }, { name: 'active', label: 'In use', kind: 'tick' }],
    })
    const writeBed = (was) => ask({ title: was ? `Change ${was.ward}, ${was.name}` : 'Add beds', label: 'Save', path: 'beds/save', wide: false, fixed: was ? { id: was._id } : {}, first: was ? { ward: was.ward, name: was.name, rate: was.rate, active: was.active } : {}, fields: [{ name: 'ward', label: 'Ward', need: true, long: 60 }, { name: 'name', label: was ? 'Bed' : 'Beds', need: true, long: was ? 40 : 2000, hint: was ? '' : 'Several at once, with commas between: Bed 1, Bed 2' }, { name: 'rate', label: 'Price of a night', kind: 'number', need: true }, was ? { name: 'active', label: 'In use', kind: 'tick' } : null] })
    const writeSettings = () => ask({ title: 'Clinic settings', label: 'Save the settings', path: 'settings/save', first: { ...data.settings }, body: ({ consentText, retentionYears, pharmacyDepartment, bedDepartment }) => ({ consentText, retentionYears, pharmacyDepartment, bedDepartment }), fields: [{ name: 'retentionYears', label: 'Years a record stays in use after the last visit', kind: 'number', need: true, hint: 'After that, opening it needs a reason. Nothing is deleted.' }, { name: 'pharmacyDepartment', label: 'Department for drugs', long: 60 }, { name: 'bedDepartment', label: 'Department for beds', long: 60 }, { name: 'consentText', label: 'What patients agree to', kind: 'area', need: true, long: 4000 }] })
    const consume = () => ask({ title: 'Record consumables', label: 'Save', path: 'uses/save', first: { day: data.today, lines: [{ id: 1 }], location: data.places.length === 1 ? data.places[0] : '' }, intro: 'For gloves, syringes and other things used up and not billed to a patient.', fields: [departmentField(), { name: 'location', label: 'Taken from', kind: 'select', need: true, options: plainChoices(data.places) }, day('Used on'), { name: 'lines', label: 'What was used', kind: 'lines', add: 'Add a product', cols: [{ name: 'productId', label: 'Product', kind: 'select', options: goods() }, { name: 'quantity', label: 'Quantity', kind: 'number' }] }, { name: 'note', label: 'Note', kind: 'area', long: 300 }] })
    const makeClaim = () => ask({ title: 'Make a claim', label: 'Make the claim', path: 'claims/make', wide: false, first: { from: `${data.today.slice(0, 8)}01`, to: data.today, schemeId: data.schemes[0]?._id || '' }, intro: 'Every billed visit of the scheme in these dates that is not on a claim yet.', fields: [{ name: 'schemeId', label: 'Scheme', kind: 'select', need: true, options: choices(data.schemes, (s) => s.name) }, { name: 'from', label: 'Billed from', kind: 'date', need: true }, { name: 'to', label: 'Billed to', kind: 'date', need: true }], onDone: (r) => setAt({ kind: 'claim', id: r.id }) })
    const printClaim = (c) => printPaper({
        title: 'Claim', no: c.claimNo, wide: true, company: page.companyInfo, facts: [['To', c.schemeName], ['Visits billed', `${c.from} to ${c.to}`], ['Made on', c.madeDay], ['Sent on', c.sentDay]],
        tables: [{ heads: ['Visit', 'Day', 'Patient', 'Member', 'Approval code', 'Services', 'Invoice', ['Total'], ['Patient paid'], ['Claimed']], rows: c.lines.map((l) => [l.visitNo, l.day, l.patient, l.memberNo, l.approvalCode, l.services, l.invoiceNo, naira(l.total), naira(l.copay), naira(l.amount)]) }],
        sums: [['Total claimed', naira(c.amount)]], signatures: ['For the clinic', 'For the scheme'],
    })

    // ---------- tabs ----------
    const front = may.desk || may.manage || may.record
    const tabs = (d) => [
        { key: 'visits', label: `Visits${hereNow().length ? ` (${hereNow().length} here)` : ''}`, name: 'Visits', rows: d.visits, search: ['visitNo', 'patient', 'doctorName', 'invoiceNo'], show: [['', 'Every visit'], ['open', 'Here now'], ['billed', 'Billed'], ...(may.money ? [['owes', 'Patient still owes']] : [])], match: (v, show) => !show || (show === 'owes' ? v.status === 'billed' && v.balance > 0 : v.status === show), heads: ['Visit', 'Patient', 'Kind', 'Arrived', 'Seen by', ...(may.money ? ['Paid by', 'Invoice', ['On the folio']] : []), 'State'], cells: (v) => [button('visit', v._id, v.visitNo), patient(v), titled(v.type), v.day, v.doctorName || '-', ...(may.money ? [payerWords(v.payer), v.invoiceNo ? link('business-partners', { doc: v.invoiceNo }, v.invoiceNo) : '-', [naira(v.balance)]] : []), tagOf(VISIT, v.status)], nothing: 'A visit starts when a patient is checked in.', actions: may.desk ? <Button variant='primary' onClick={() => checkIn()}><IoAdd /> Check a patient in</Button> : null },
        { key: 'patients', label: 'Patients', rows: d.patients, search: ['name', 'patientNo', 'phone'], heads: front ? ['Patient', 'Gender', 'Born', 'Phone', 'Paid by', 'Registered'] : ['Patient'], cells: (p) => (front ? [button('patient', p._id, `${p.name} (${p.patientNo})`), p.gender || '-', p.birthDay, p.phone || '-', payerWords(p.payer), p.registeredDay] : [button('patient', p._id, `${p.name} (${p.patientNo})`)]), nothing: may.desk ? 'Register the first patient.' : 'No one is registered.', actions: may.desk ? <Button variant='primary' onClick={() => writePatient()}><IoAdd /> Register a patient</Button> : null },
        may.desk || may.record ? { key: 'appointments', label: 'Appointments', rows: d.appointments, search: ['patient', 'doctorName', 'day'], show: [['', 'Every appointment'], ['today', 'Today'], ['later', 'Still to come'], ['missed', 'Missed']], match: (a, show) => !show || (show === 'today' ? a.day === d.today : show === 'later' ? a.status === 'booked' && a.day >= d.today : a.status === show), isVoid: (a) => a.status === 'cancelled', heads: ['Day', 'Time', 'Patient', 'Sees', 'State', ''], cells: (a) => [a.day, a.time, patient(a), a.doctorName, tagOf(BOOKED, a.status), a.status === 'booked' ? <span className='mp-buttons'>{may.desk && a.day <= d.today ? <Button small variant='primary' onClick={() => checkIn('', a)}>Check in</Button> : null}<Button small onClick={() => book(a)}>Move</Button><Button small onClick={() => ask({ title: `Close the appointment of ${a.patient}`, label: 'Save', path: 'appointments/status', wide: false, fixed: { id: a._id }, first: { to: a.day < d.today ? 'missed' : 'cancelled' }, fields: [{ name: 'to', label: 'What happened', kind: 'select', blank: false, options: [['cancelled', 'It was cancelled'], ['missed', 'They did not come']] }, { name: 'reason', label: 'Why', long: 200 }] })}>Close</Button></span> : a.visitNo || ''], nothing: 'Book the first one.', actions: <Button variant='primary' onClick={() => book()}><IoAdd /> Book an appointment</Button> } : null,
        may.dispense || may.record ? { key: 'pharmacy', label: `Pharmacy${may.dispense && d.prescriptions.some((s) => ['sent', 'part'].includes(s.status)) ? ` (${d.prescriptions.filter((s) => ['sent', 'part'].includes(s.status)).length})` : ''}`, name: 'Prescriptions', rows: d.prescriptions, search: ['rxNo', 'patient', 'visitNo', 'prescriber'], show: [['', 'Every prescription'], ...Object.entries(RX).map(([k, [w]]) => [k, w])], match: (s, show) => !show || s.status === show, heads: ['Prescription', 'Patient', 'Visit', 'Day', 'Prescribed by', 'State'], cells: (s) => [<Open onClick={() => setRecord({ kind: 'script', id: s._id, patientId: s.patientId })}>{s.rxNo}</Open>, patient(s), visitButton(s), s.day, s.prescriber, tagOf(RX, s.status)], nothing: 'Prescriptions come from the clinical record of a visit.' } : null,
        may.lab || may.record ? { key: 'lab', label: `Laboratory and imaging${may.lab && d.requests.some((r) => r.status === 'requested') ? ` (${d.requests.filter((r) => r.status === 'requested').length})` : ''}`, name: 'Requests', rows: d.requests, search: ['reqNo', 'patient', 'visitNo', 'askedBy'], show: [['', 'Every request'], ...Object.entries(TEST).map(([k, [w]]) => [k, w])], match: (r, show) => !show || r.status === show, heads: ['Request', 'Kind', 'Patient', 'Visit', 'Asked for', 'Asked by', 'Result', 'State'], cells: (r) => [<Open onClick={() => setRecord({ kind: 'test', id: r._id, patientId: r.patientId })}>{r.reqNo}</Open>, KINDS[r.kind], patient(r), visitButton(r), r.day, r.askedBy, r.resultDay || '-', tagOf(TEST, r.status)], nothing: 'Tests are asked for from the clinical record of a visit.' } : null,
        may.wards || may.manage || may.desk ? {
            key: 'wards', label: 'Wards', name: 'Beds', rows: d.beds, search: ['ward', 'name'], isVoid: (b) => !b.active, show: [['', 'Every bed'], ['free', 'Free'], ['taken', 'In use']], match: (b, show) => !show || (show === 'free') === !live.some((a) => a.liveBed === b._id), heads: ['Ward', 'Bed', ['A night'], 'Patient', 'Since', ''],
            cells: (b) => { const a = live.find((x) => x.liveBed === b._id); return [b.ward, may.manage ? <Open onClick={() => writeBed(b)}>{b.name}</Open> : b.name, [naira(b.rate)], a ? <Sub under={a.admissionNo}>{patient(a)}</Sub> : <Tag tone='good'>Free</Tag>, a?.admittedDay || '-', a && may.wards ? <span className='mp-buttons'><Button small onClick={() => ask({ title: `Move ${a.patient}`, label: 'Move', path: 'admissions/move', wide: false, fixed: { id: a._id }, first: { day: d.today }, intro: 'Nights in the first bed are charged up to that day.', fields: [{ name: 'bedId', label: 'To which bed', kind: 'select', need: true, options: freeBeds() }, day()] })}>Move</Button><Button small onClick={() => page.send('admissions/nights', { id: a._id })}>Charge nights</Button><Button small variant='primary' onClick={() => ask({ title: `Discharge ${a.patient}`, label: 'Discharge', path: 'admissions/discharge', wide: false, fixed: { id: a._id }, first: { day: d.today }, intro: 'The nights left are charged, and the bed is free again.', fields: [day('Discharged on'), { name: 'note', label: 'Note for the ward list', long: 300, hint: 'Nothing about their health.' }] })}>Discharge</Button></span> : ''] },
            nothing: 'Add wards and beds with the price of a night.', actions: <>{may.manage ? <Button onClick={() => writeBed()}>Add beds</Button> : null}{may.wards ? <Button variant='primary' onClick={() => admit()}><IoAdd /> Admit a patient</Button> : null}</>,
        } : null,
        may.billing ? { key: 'claims', label: 'Claims', rows: d.claims, search: ['claimNo', 'schemeName'], isVoid: (c) => c.status === 'withdrawn', show: [['', 'Every claim'], ...Object.entries(CLAIM).map(([k, [w]]) => [k, w])], match: (c, show) => !show || c.status === show, heads: ['Claim', 'Scheme', 'Visits billed', 'Sent', ['Visits'], ['Claimed'], ['Refused'], ['Paid'], ['Left'], 'State'], cells: (c) => [button('claim', c._id, c.claimNo), c.schemeName, `${c.from} to ${c.to}`, c.sentDay || '-', [c.lines.length], [naira(c.amount)], [c.refused ? naira(c.refused) : '-'], [naira(c.paid)], [naira(c.left)], tagOf(CLAIM, c.status)], nothing: 'Bill visits of scheme members, then put them on a claim.', actions: <Button variant='primary' onClick={makeClaim}><IoAdd /> Make a claim</Button> } : null,
        may.dispense || may.wards || may.lab || may.manage ? { key: 'uses', label: 'Consumables', rows: d.uses.map((u) => ({ ...u, words: u.lines.map((l) => `${l.name}: ${qty(l.quantity)} ${l.unit}`).join(', ') })), search: ['useNo', 'department', 'words'], heads: ['Number', 'Day', 'Department', 'What was used', 'From', ...(may.manage ? [['Cost'], ...(expected.show ? [[EXPECTED_LABEL]] : [])] : []), 'By'], cells: (u) => [u.useNo, u.day, u.department, u.words, u.location, ...(may.manage ? [[naira(u.cost)], ...(expected.show ? [[naira(expected.ref(u.useNo))]] : [])] : []), who(u.by)], nothing: 'Record what each department uses up.', actions: <Button variant='primary' onClick={consume}><IoAdd /> Record consumables</Button> } : null,
        may.manage || may.billing ? { key: 'services', label: 'Services and schemes', name: 'Services', rows: d.services, search: ['name', 'department', 'kind'], isVoid: (s) => !s.active, above: <Section title='Schemes' heads={['Scheme', 'Billed to', ['Patient pays'], 'Approval code', ['Agreed prices'], 'State']} rows={d.schemes.map((s) => ({ key: s._id, cells: [<Open onClick={() => writeScheme(s)}>{s.name}</Open>, link('business-partners', { customer: s.customerId }, `${s.customerName}${s.customerNo ? ` (${s.customerNo})` : ''}`), [`${s.copayPercent}%`], s.needsCode ? 'Needed' : 'Not needed', [s.tariff.length], s.active ? <Tag tone='good'>In use</Tag> : 'Not in use'] }))}><div className='mp-buttons'><Button onClick={() => writeScheme()}><IoAdd /> Add a scheme</Button></div></Section>, heads: ['Service', 'Kind', 'Department', ['Price'], 'State'], cells: (s) => [may.manage ? <Open onClick={() => writeService(s)}>{s.name}</Open> : s.name, KINDS[s.kind], s.department, [naira(s.price)], s.active ? <Tag tone='good'>Offered</Tag> : 'Not offered'], nothing: 'List what the clinic charges for: consultations, tests and procedures. Drugs are priced in Inventory.', actions: may.manage ? <><Button onClick={writeSettings}>Settings</Button><Button variant='primary' onClick={() => writeService()}><IoAdd /> Add a service</Button></> : null } : null,
        may.manage ? { key: 'access', label: 'Who opened records', body: <AccessLog page={page} ask={ask} /> } : null,
        may.manage || may.billing ? { key: 'reports', label: 'Reports', body: <Reports page={page} kinds={reports} /> } : null,
    ].map((t) => (Object.values(may).some(Boolean) ? t : null))
    const revenue = [['Charges', 'charges', 'num'], ['Revenue', 'amount', 'money']]
    const reports = {
        departments: { name: 'Revenue by department', rows: (a) => a.departments, totals: ['charges', 'amount'], columns: [['Department', 'department'], ...revenue] },
        payers: { name: 'Revenue by payer', rows: (a) => a.payers, totals: ['charges', 'amount'], columns: [['Payer', 'payer'], ...revenue] },
        services: { name: 'Revenue by service', rows: (a) => a.services, totals: ['charges', 'amount'], columns: [['Service', 'service'], ...revenue] },
        claims: { name: 'Claims outstanding', undated: true, note: 'Every claim not fully paid', rows: (a) => a.claims, totals: ['amount', 'refused', 'paid', 'left'], columns: [['Claim', 'claimNo'], ['Scheme', 'scheme'], ['Sent', 'sentDay'], ['Days waiting', 'days', 'num', (r) => r.days ?? '-'], ['Claimed', 'amount', 'money'], ['Refused', 'refused', 'money'], ['Paid', 'paid', 'money'], ['Left', 'left', 'money']], nothing: 'Nothing is waiting to be paid.' },
        consumables: { name: 'Consumables by department', rows: (a) => a.consumables, totals: ['cost'], columns: [['Department', 'department'], ['Product', 'product'], ['Quantity', 'quantity', 'num'], ['Cost', 'cost', 'money']] },
        visits: { name: 'Visits', rows: (a) => a.visits, totals: ['visits'], columns: [['Kind', 'type'], ['Visits', 'visits', 'num'], ['Patients', 'patients', 'num']] },
        wards: { name: 'Bed use', rows: (a) => a.wards, totals: ['beds', 'nights'], columns: [['Ward', 'ward'], ['Beds', 'beds', 'num'], ['Nights used', 'nights', 'num'], ['In use', 'used', 'percent']], nothing: 'No beds are set up.' },
    }

    // ---------- one record ----------
    const openRecord = (patientId, visitId = '') => setRecord({ kind: 'record', patientId, visitId })
    const panel = () => {
        if (at.kind === 'patient') {
            const visits = data.visits.filter((v) => v.patientId === open._id)
            const here = visits.find((v) => v.status === 'open')
            return (
                <Panel title={`${open.name} (${open.patientNo})`} subtitle={here ? `Here now on ${here.visitNo}` : 'Patient'} onClose={close} actions={<>
                    {may.desk ? <Button onClick={() => writePatient(open)}>Change</Button> : null}{may.desk || may.record ? <Button onClick={() => book(null, open._id)}>Book an appointment</Button> : null}
                    {may.record ? <Button variant={here ? 'primary' : 'secondary'} onClick={() => openRecord(open._id, here?._id)}>Open the clinical record</Button> : null}{may.desk && !here ? <Button variant='primary' onClick={() => checkIn(open._id)}>Check in</Button> : null}
                </>}>
                    {front ? <Facts rows={[['Gender', open.gender], ['Date of birth', open.birthDay], ['Phone', open.phone], ['Email', open.email], ['Address', open.address], ['Next of kin', open.nextOfKin ? `${open.nextOfKin.name}${open.nextOfKin.relation ? `, ${open.nextOfKin.relation}` : ''}, ${open.nextOfKin.phone}` : ''], ['Paid by', payerWords(open.payer)], ['Registered on', open.registeredDay], ['Consent', open.consent ? `${open.consent.by} agreed on ${open.consent.day}, wording ${open.consent.version}` : '']]} /> : null}
                    <Section title='Visits in the last 90 days' heads={['Visit', 'Kind', 'Arrived', 'State']} rows={visits.map((v) => ({ key: v._id, cells: [button('visit', v._id, v.visitNo), titled(v.type), v.day, tagOf(VISIT, v.status)] }))}>{visits.length ? null : <p className='ux-note'>None.</p>}</Section>
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'visit') {
            const a = inBed(open._id)
            return (
                <Panel title={open.visitNo} subtitle={open.patient} onClose={close} actions={<>
                    {may.money && (may.desk || may.billing) && open.status === 'open' ? <Button onClick={() => ask({ title: `Who pays for ${open.visitNo}`, label: 'Save', path: 'visits/payer', fixed: { id: open._id }, first: { ...payerFirst(open.payer), approvalCode: open.approvalCode }, fields: (f) => [...payerFields(f), f.payerKind === 'scheme' ? { name: 'approvalCode', label: 'Approval code', long: 60 } : null, whyField()] })}>Change who pays</Button> : null}
                    {open.status === 'open' && data.services.length && (may.desk || may.billing || may.notes || may.wards) ? <Button onClick={() => addCharge(open)}>Add a charge</Button> : null}
                    {open.status === 'open' && may.wards && !a ? <Button onClick={() => admit(open._id)}>Admit</Button> : null}
                    {may.record ? <Button variant={open.status === 'open' && !may.billing ? 'primary' : 'secondary'} onClick={() => openRecord(open.patientId, open.status === 'open' ? open._id : '')}>Open the clinical record</Button> : null}
                    {(may.desk || may.billing) && open.balance > 0 ? <Button onClick={() => takePayment(open)}>Take a payment</Button> : null}
                    {(may.desk || may.billing) && open.status === 'open' ? <Button variant='primary' onClick={() => billVisit(open)}>Bill the visit</Button> : null}
                </>}>
                    <Facts rows={[['State', tagOf(VISIT, open.status)], ['Patient', patient(open)], ['Kind', titled(open.type)], ['Arrived', open.day], ['Seen by', open.doctorName], ['In', a ? `${a.stays[a.stays.length - 1].ward}, ${a.stays[a.stays.length - 1].bed}` : ''], ...(may.money ? [['Paid by', payerWords(open.payer)], ['Approval code', open.approvalCode], ['Billed on', open.billedDay], ['Invoice', open.invoiceNo ? link('business-partners', { doc: open.invoiceNo }, open.invoiceNo) : ''], ['Claim', open.claimNo ? button('claim', open.claimId, open.claimNo) : '']] : [])]} />
                    {may.money ? <VisitMoney page={page} visit={open} link={link} ask={ask} /> : null}
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        return (
            <Panel title={open.claimNo} subtitle={open.schemeName} onClose={close} actions={<>
                {open.status === 'draft' ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Withdraw ${open.claimNo}`, label: 'Withdraw it', danger: true, wide: false, path: 'claims/status', fixed: { id: open._id, to: 'withdrawn' }, intro: 'Its visits can then go on another claim.', fields: [whyField()] })}>Withdraw</Button> : null}
                <Button onClick={() => printClaim(open)}><IoDownloadOutline /> PDF</Button>
                {open.status === 'draft' ? <Button variant='primary' onClick={() => ask({ title: `${open.claimNo} was sent`, label: 'Mark it sent', wide: false, path: 'claims/status', fixed: { id: open._id, to: 'sent' }, first: { day: data.today }, fields: [day('Sent on'), { name: 'note', label: 'Note', long: 200 }] })}>It was sent</Button> : null}
                {['sent', 'answered'].includes(open.status) ? <><Button onClick={() => ask({ title: `Their answer to ${open.claimNo}`, label: 'Save the answer', path: 'claims/answer', fixed: { id: open._id }, first: { day: data.today, lines: open.lines.filter((l) => !l.refused).map((l) => ({ id: l.visitId, visitId: l.visitId, name: `${l.visitNo}, ${l.patient}, ${naira(l.amount)}`, refused: '', why: '', patientPays: '' })) }, body: (f) => ({ day: f.day, lines: f.lines.map(({ visitId, refused, why, patientPays }) => ({ visitId, refused, why, patientPays })) }), intro: 'Enter only what they refused. The rest counts as accepted.', fields: [day('Answered on'), { name: 'lines', label: 'Visits', kind: 'lines', fixed: true, cols: [{ name: 'name', wide: true, of: (l) => ({ words: l.name }) }, { name: 'refused', label: 'Refused', kind: 'number' }, { name: 'why', label: 'Why', wide: true, long: 200 }, { name: 'patientPays', label: 'Then', kind: 'select', blank: 'Write it off', options: [['patient', 'The patient pays it']] }] }] })}>Record their answer</Button><Button variant='primary' onClick={() => ask({ title: `Payment on ${open.claimNo}`, label: 'Save the payment', path: 'claims/pay', wide: false, fixed: { id: open._id }, first: { day: data.today, amount: open.left }, fields: (f) => [{ name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'method', label: 'Paid by', kind: 'select', need: true, options: plainChoices(data.methods) }, { name: 'reference', label: 'Receipt or reference', need: !!f.method && f.method.toLowerCase() !== 'cash', long: 80 }, day('Paid on')] })}>Record a payment</Button></> : null}
            </>}>
                <Facts rows={[['State', tagOf(CLAIM, open.status)], ['Visits billed', `${open.from} to ${open.to}`], ['Made on', open.madeDay], ['Sent on', open.sentDay], ['Answered on', open.answeredDay], ['Claimed', naira(open.amount)], ['Refused', open.refused ? naira(open.refused) : ''], ['Paid', naira(open.paid)], ['Left', <strong>{naira(open.left)}</strong>]]} />
                <Section title='Visits' heads={['Visit', 'Patient', 'Member', 'Approval code', 'Invoice', ['Claimed'], ['Refused']]} rows={open.lines.map((l) => ({ key: l.visitId, cells: [button('visit', l.visitId, l.visitNo), l.patient, l.memberNo, l.approvalCode || '-', link('business-partners', { doc: l.invoiceNo }, l.invoiceNo), [naira(l.amount)], [l.refused ? <Sub under={`${l.why}. ${l.patientPays ? 'The patient pays it.' : 'Written off.'}`}>{naira(l.refused)}</Sub> : '-']] }))} />
                {open.payments?.length ? <Section title='Payments' heads={['Day', 'How', 'Receipts', ['Amount']]} rows={open.payments.map((p) => ({ key: p.key, cells: [p.day, `${p.method}${p.reference ? ` ${p.reference}` : ''}`, (p.receipts || []).join(', '), [naira(p.amount)]] }))} /> : null}
                <History steps={open.history} who={who} />
            </Panel>
        )
    }
    const shared = { page, ask, closeRecord: () => setRecord(null), at: record }
    return (
        <ModuleTabs page={page} title='Clinic' description='Patients, visits, pharmacy, laboratory, wards, billing and claims.' tabs={tabs} first='visits' from={from} back={back}>
            {data && !Object.values(may).some(Boolean) ? <Notice title='Nothing here is open to you yet'>A workspace admin gives you what you need under Team Access, Clinic.</Notice> : null}
            {open ? panel() : null}
            {record?.kind === 'record' ? <RecordPanel key={record.patientId} {...shared} /> : null}
            {record?.kind === 'script' ? <PrescriptionPanel key={record.id} {...shared} /> : null}
            {record?.kind === 'test' ? <TestPanel key={record.id} {...shared} /> : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(Clinic)
