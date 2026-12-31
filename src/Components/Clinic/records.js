import { useContext, useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Field, LoadFailed, Loading, Notice, Tag } from '../Shared/ui/kit'
import { Facts, naira, qty, timeOf } from '../Shared/modulePage'
import { choices, Panel, plainChoices, Section, Sub, whyField } from '../Shared/moduleKit'
import { printPaper } from '../../utils/paperPdf'

// Clinical records. Each panel asks the server for its record when it opens,
// and the server writes who, whose and when before it answers. Nothing here
// is kept once the panel closes.

const SIGNS = [['temperature', 'Temperature', '°C'], ['systolic', 'Upper pressure', 'mmHg'], ['diastolic', 'Lower pressure', 'mmHg'], ['pulse', 'Pulse', 'a minute'], ['breathing', 'Breathing', 'a minute'], ['oxygen', 'Oxygen', '%'], ['weight', 'Weight', 'kg'], ['height', 'Height', 'cm']]
const signs = (v = {}) => [v.systolic || v.diastolic ? `Pressure ${v.systolic || '-'}/${v.diastolic || '-'}` : '', ...SIGNS.filter(([k]) => v[k] !== undefined && !['systolic', 'diastolic'].includes(k)).map(([k, w, unit]) => `${w} ${v[k]} ${unit}`)].filter(Boolean).join(', ')
const KIND = { vitals: 'Vital signs', note: 'Note', diagnosis: 'Diagnosis', allergies: 'Allergies' }
const wordsOf = (n) => [n.kind === 'vitals' ? signs(n.values) : '', n.words, n.kind === 'diagnosis' ? `${n.code ? `${n.code}, ` : ''}${n.certain}` : ''].filter(Boolean).join('. ')
const ageOf = (born, today) => { if (!born) return ''; const years = Number(today.slice(0, 4)) - Number(born.slice(0, 4)) - (today.slice(5) < born.slice(5) ? 1 : 0); return years < 1 ? 'Under 1 year' : `${years} ${years === 1 ? 'year' : 'years'}` }

/** Opens one record. A very old one is refused until a reason is given. */
const useRecord = (page, path, body, turn) => {
    const [state, setState] = useState({})
    const [reason, setReason] = useState('')
    const go = async (why = reason) => { setState((s) => ({ answer: s.answer })); const resp = await page.ask(path, { ...body, reason: why }); setState(resp.ok ? { answer: resp } : { failed: resp.mess, old: resp.code === 'PAST_RETENTION' }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { go() }, [path, JSON.stringify(body), turn])
    return { ...state, reason, setReason, go }
}
const Gate = ({ from, label, children }) => {
    if (from.old) return <Notice title='This record is past the years records stay in use' action={<Button variant='primary' disabled={!from.reason.trim()} onClick={() => from.go()}>Open it</Button>}><p>{from.failed}</p><Field label='Why you are opening it'><input value={from.reason} maxLength={300} onChange={(e) => from.setReason(e.target.value)} /></Field></Notice>
    if (from.failed) return <LoadFailed onRetry={() => from.go()}>{from.failed}</LoadFailed>
    return from.answer ? children(from.answer) : <Loading label={label} rows={4} />
}
const LOGGED = 'Opening and printing this is on the access log.'

const Results = ({ results, fileSrc }) => results.map((r) => (
    <div key={r._id} className='mp-box'>
        <Sub under={`${r.name}, ${timeOf(r.at)}${r.replacedBy ? '. Replaced by a later result' : ''}${r.reason ? `. Corrected: ${r.reason}` : ''}`}>{r.words || 'Result'}</Sub>
        {r.values.length ? <Facts rows={r.values.map((v) => [v.name, `${v.value}${v.unit ? ` ${v.unit}` : ''}${v.range ? ` (usual ${v.range})` : ''}`])} /> : null}
        {(r.photos || []).map((id, i) => <a key={id} href={fileSrc?.(id)} target='_blank' rel='noopener noreferrer'><img className='mp-proof' src={fileSrc?.(id)} alt={`${r.reqNo}, ${i + 1}`} /></a>)}
    </div>
))
const testPaper = (page, patient, r, results) => {
    const now = results.filter((x) => !x.replacedBy)
    return { title: 'Laboratory result', no: r.reqNo, company: page.companyInfo, facts: [['Patient', `${patient.name} (${patient.patientNo})`], ['Age', ageOf(patient.birthDay, page.data.today)], ['Gender', patient.gender], ['Test', r.name], ['Asked for by', r.askedBy], ['Asked for on', r.day], ['Result on', r.resultDay]], tables: now.some((x) => x.values.length) ? [{ heads: ['Measured', 'Result', 'Unit', 'Usual range'], rows: now.flatMap((x) => x.values.map((v) => [v.name, v.value, v.unit, v.range])) }] : [], notes: now.map((x) => x.words), signatures: [`${now[0]?.name || 'Laboratory'}`] }
}

export const RecordPanel = ({ page, ask, at, closeRecord }) => {
    const { data } = page
    const { may } = data
    const { fileSrc } = useContext(ContextProvider)
    const [turn, setTurn] = useState(0)
    const from = useRecord(page, 'record/open', { patientId: at.patientId }, turn)
    const again = () => setTurn((n) => n + 1)
    const here = data.visits.find((v) => v.patientId === at.patientId && v.status === 'open')
    const a = from.answer
    const write = (title, kind, fields, first = {}) => ask({ title, label: 'Save', path: 'notes/add', fixed: { visitId: here._id, kind }, first, fields, onDone: again })
    const vitalFields = [...SIGNS.map(([name, label, unit]) => ({ name, label: `${label}, ${unit}`, kind: 'number' })), { name: 'words', label: 'Remark', kind: 'area' }]
    const correct = (n) => ask({ title: `Correct this ${KIND[n.kind].toLowerCase()}`, label: 'Save the correction', path: 'notes/add', fixed: { amends: n._id }, first: { ...(n.values || {}), words: n.words, code: n.code, certain: n.certain || 'suspected' }, intro: 'The first entry stays on the record, marked as corrected.', fields: [whyField('What was wrong'), ...(n.kind === 'vitals' ? vitalFields : diagnosisFields(n.kind))], onDone: again })
    const diagnosisFields = (kind) => [...(kind === 'diagnosis' ? [{ name: 'code', label: 'ICD code', long: 20 }, { name: 'certain', label: 'How sure', kind: 'select', blank: false, options: [['suspected', 'Suspected'], ['confirmed', 'Confirmed']] }] : []), { name: 'words', label: KIND[kind], kind: 'area', need: true, long: 8000 }]
    const tests = data.services.filter((s) => s.active && ['laboratory', 'imaging'].includes(s.kind))
    const print = async () => {
        if (!(await page.send('record/print', { patientId: at.patientId, what: 'record', reason: from.reason }, { reload: false })).ok) return
        printPaper({
            title: 'Clinical record', no: a.patient.patientNo, company: page.companyInfo, facts: [['Patient', `${a.patient.name} (${a.patient.patientNo})`], ['Born', a.patient.birthDay], ['Gender', a.patient.gender], ['Allergies', a.patient.allergies || 'None recorded']],
            tables: [{ title: 'Notes', heads: ['When', 'Kind', 'What', 'By'], rows: a.notes.map((n) => [timeOf(n.at), `${KIND[n.kind]}${n.amendedBy ? ' (corrected later)' : ''}`, wordsOf(n), n.name]) }, { title: 'Prescriptions', heads: ['Number', 'Day', 'Drugs', 'By'], rows: a.prescriptions.map((s) => [s.rxNo, s.day, s.lines.map((l) => `${l.name} ${qty(l.quantity)} ${l.unit}, ${l.dose}`).join('; '), s.prescriber]) }, { title: 'Tests', heads: ['Number', 'Day', 'Test', 'Result'], rows: a.requests.map((r) => [r.reqNo, r.day, r.name, r.results.filter((x) => !x.replacedBy).map((x) => [x.words, ...x.values.map((v) => `${v.name} ${v.value} ${v.unit}`)].filter(Boolean).join(', ')).join('; ') || r.status]) }],
        })
    }
    return (
        <Panel title='Clinical record' subtitle={a ? `${a.patient.name} (${a.patient.patientNo})` : ''} onClose={closeRecord} actions={a ? <>
            <Button onClick={print}><IoDownloadOutline /> Print</Button>
            <Button onClick={() => ask({ title: 'Allergies', label: 'Save', path: 'allergies/save', wide: false, fixed: { patientId: at.patientId }, first: { allergies: a.patient.allergies }, fields: [{ name: 'allergies', label: 'Allergies', kind: 'area', hint: 'Leave it empty when none are known.' }], onDone: again })}>Allergies</Button>
            {here && may.notes ? <><Button onClick={() => write('Vital signs', 'vitals', vitalFields)}>Vital signs</Button><Button onClick={() => write('Diagnosis', 'diagnosis', diagnosisFields('diagnosis'), { certain: 'suspected' })}>Diagnosis</Button></> : null}
            {here && tests.length ? <Button onClick={() => ask({ title: 'Ask for tests', label: 'Send the request', path: 'lab/request', fixed: { visitId: here._id }, first: { serviceIds: [] }, intro: 'Each test goes on the bill when it is asked for.', fields: [{ name: 'question', label: 'What you want to know', kind: 'area' }, { name: 'serviceIds', label: 'Tests', kind: 'many', options: tests.map((s) => [s._id, `${s.name}, ${s.department}`]) }], onDone: again })}>Ask for tests</Button> : null}
            {here && may.prescribe ? <Button onClick={() => ask({ title: 'Prescribe', label: 'Send to the pharmacy', path: 'prescriptions/save', fixed: { visitId: here._id }, first: { lines: [{ id: 1 }] }, intro: a.patient.allergies ? `Allergies: ${a.patient.allergies}` : 'No allergies are recorded.', fields: [{ name: 'lines', label: 'Drugs', kind: 'lines', one: 'drug', add: 'Add a drug', cols: [{ name: 'productId', label: 'Drug', kind: 'select', options: choices(data.products) }, { name: 'quantity', label: 'How many', kind: 'number' }, { name: 'dose', label: 'How it is taken', wide: true, long: 200 }] }, { name: 'note', label: 'Note to the pharmacy', kind: 'area' }], onDone: again })}>Prescribe</Button> : null}
            {here && may.notes ? <Button variant='primary' onClick={() => write('Consultation note', 'note', diagnosisFields('note'))}><IoAdd /> Write a note</Button> : null}
        </> : null}>
            <Gate from={from} label='Opening the record'>{(r) => (
                <>
                    <p className='ux-note'>{LOGGED}{here ? '' : ' The patient is not checked in, so nothing new can be written.'}</p>
                    <Facts rows={[['Age', ageOf(r.patient.birthDay, data.today)], ['Gender', r.patient.gender], ['Allergies', r.patient.allergies ? <Tag tone='bad'>{r.patient.allergies}</Tag> : 'None recorded']]} />
                    <Section title='Notes' heads={['When', 'Kind', 'What', 'By', '']} rows={r.notes.map((n) => ({ key: n._id, void: !!n.amendedBy, cells: [timeOf(n.at), <Sub under={n.visitNo}>{KIND[n.kind]}</Sub>, <Sub under={n.reason ? `Corrects an earlier entry: ${n.reason}` : ''}>{wordsOf(n)}</Sub>, n.name, may.notes && !n.amendedBy && n.kind !== 'allergies' ? <Button small onClick={() => correct(n)}>Correct</Button> : ''] }))}>{r.notes.length ? null : <p className='ux-note'>Nothing is written yet.</p>}</Section>
                    <Section title='Prescriptions' heads={['Number', 'Day', 'Drugs', 'By', 'State']} rows={r.prescriptions.map((s) => ({ key: s._id, void: s.status === 'cancelled', cells: [s.rxNo, s.day, s.lines.map((l) => <Sub key={l.id} under={`${l.dose}. Given ${qty(l.given)} of ${qty(l.quantity)}`}>{l.name}</Sub>), s.prescriber, <Tag>{{ sent: 'With the pharmacy', part: 'Part given', dispensed: 'Given', cancelled: 'Cancelled' }[s.status]}</Tag>] }))}>{r.prescriptions.length ? null : <p className='ux-note'>None.</p>}</Section>
                    <Section title='Tests' heads={['Number', 'Day', 'Test', 'Result']} rows={r.requests.map((x) => ({ key: x._id, void: x.status === 'cancelled', cells: [x.reqNo, x.day, x.name, x.results.length ? <Results results={x.results} fileSrc={fileSrc} /> : x.status === 'cancelled' ? 'Cancelled' : 'Waiting'] }))}>{r.requests.length ? null : <p className='ux-note'>None.</p>}</Section>
                </>
            )}</Gate>
        </Panel>
    )
}

export const PrescriptionPanel = ({ page, ask, at, closeRecord }) => {
    const { data } = page
    const { may } = data
    const [turn, setTurn] = useState(0)
    const from = useRecord(page, 'prescriptions/open', { id: at.id }, turn)
    const again = () => setTurn((n) => n + 1)
    const a = from.answer
    const s = a?.prescription
    const waits = s && ['sent', 'part'].includes(s.status)
    const left = (l) => Math.max(0, l.quantity - l.given)
    const print = async () => {
        if (!(await page.send('record/print', { patientId: a.patient._id, what: 'prescription', no: s.rxNo, reason: from.reason }, { reload: false })).ok) return
        printPaper({ title: 'Prescription', no: s.rxNo, company: page.companyInfo, facts: [['Patient', `${a.patient.name} (${a.patient.patientNo})`], ['Age', ageOf(a.patient.birthDay, data.today)], ['Allergies', a.patient.allergies || 'None recorded'], ['Day', s.day], ['Prescribed by', s.prescriber]], tables: [{ heads: ['Drug', ['How many'], 'How it is taken'], rows: s.lines.map((l) => [l.name, `${qty(l.quantity)} ${l.unit}`, l.dose]) }], notes: [s.note], signatures: [s.prescriber] })
    }
    const give = () => ask({
        title: `Dispense ${s.rxNo}`, label: 'Dispense', path: 'prescriptions/dispense', fixed: { id: s._id }, first: { day: data.today, location: data.places.length === 1 ? data.places[0] : '', lines: s.lines.filter((l) => left(l) > 0).map((l) => ({ id: l.id, productId: l.productId, name: l.name, quantity: left(l), price: l.price, unit: l.unit })) }, body: (f) => ({ day: f.day, location: f.location, lines: f.lines.map(({ id, quantity }) => ({ id, quantity })) }),
        intro: a.patient.allergies ? `Allergies: ${a.patient.allergies}` : 'No allergies are recorded.',
        fields: (f) => [{ name: 'location', label: 'Taken from', kind: 'select', need: true, options: plainChoices(data.places) }, { name: 'day', label: 'Given on', kind: 'date', need: true, max: data.today }, { name: 'lines', label: 'Drugs', kind: 'lines', fixed: true, cols: [{ name: 'name', wide: true, of: (l) => ({ words: `${l.name}, ${naira(l.price)} each. ${f.location ? `${qty(a.stock.find((x) => x.productId === l.productId && x.location === f.location)?.quantity)} ${l.unit} at ${f.location}` : ''}` }) }, { name: 'quantity', label: 'How many now', kind: 'number' }] }],
        onDone: again,
    })
    return (
        <Panel title={s?.rxNo || 'Prescription'} subtitle={a ? `${a.patient.name} (${a.patient.patientNo})` : ''} onClose={closeRecord} actions={a ? <>
            {waits ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Give no more of ${s.rxNo}`, label: s.given.length ? 'Close it' : 'Cancel it', danger: true, wide: false, path: 'prescriptions/cancel', fixed: { id: s._id }, fields: [whyField()], onDone: again })}>{s.given.length ? 'Give no more' : 'Cancel it'}</Button> : null}
            <Button onClick={print}><IoDownloadOutline /> Print</Button>
            {waits && may.dispense ? <Button variant='primary' onClick={give}>Dispense</Button> : null}
        </> : null}>
            <Gate from={from} label='Opening the prescription'>{() => (
                <>
                    <p className='ux-note'>{LOGGED}</p>
                    <Facts rows={[['Allergies', a.patient.allergies ? <Tag tone='bad'>{a.patient.allergies}</Tag> : 'None recorded'], ['Age', ageOf(a.patient.birthDay, data.today)], ['Prescribed', `${s.day}, ${s.prescriber}`], ['Visit', s.visitNo], ['Note', s.note]]} />
                    <Section title='Drugs' heads={['Drug', 'How it is taken', ['Prescribed'], ['Given']]} rows={s.lines.map((l) => ({ key: l.id, cells: [<span>{l.name}{l.controlled ? <> <Tag tone='warn'>Controlled</Tag></> : null}</span>, l.dose, [`${qty(l.quantity)} ${l.unit}`], [qty(l.given)]] }))} />
                    {a.charges.length ? <Section title='Given and charged' heads={['Charge', 'Day', 'Drug', ['How many'], ['Amount'], '']} rows={a.charges.map((c) => ({ key: c._id, void: c.status === 'reversed', cells: [c.chargeNo, c.day, c.description, [qty(c.quantity)], [naira(c.amount)], c.status === 'reversed' ? 'Came back' : may.dispense && data.visits.some((v) => v._id === s.visitId && v.status === 'open') ? <Button small onClick={() => ask({ title: `Take back ${c.description}`, label: 'Take it back', wide: false, path: 'prescriptions/return', fixed: { chargeId: c._id }, intro: 'It goes back into stock where it came from, and off the bill.', fields: [whyField()], onDone: again })}>Take back</Button> : ''] }))} /> : null}
                </>
            )}</Gate>
        </Panel>
    )
}

export const TestPanel = ({ page, ask, at, closeRecord }) => {
    const { data } = page
    const { may } = data
    const { fileSrc } = useContext(ContextProvider)
    const [turn, setTurn] = useState(0)
    const from = useRecord(page, 'lab/open', { id: at.id }, turn)
    const again = () => setTurn((n) => n + 1)
    const a = from.answer
    const r = a?.request
    const print = async () => {
        if (!(await page.send('record/print', { patientId: a.patient._id, what: 'result', no: r.reqNo, reason: from.reason }, { reload: false })).ok) return
        printPaper(testPaper(page, a.patient, r, a.results))
    }
    const result = () => ask({
        title: r.status === 'done' ? `Correct ${r.reqNo}` : `Result of ${r.reqNo}`, label: 'Save the result', path: 'lab/result', fixed: { id: r._id }, folder: 'Results', collection: 'LabResults', first: { values: [{ id: 1 }] }, intro: r.status === 'done' ? 'The earlier result stays on the record, marked as replaced.' : '',
        fields: [r.status === 'done' ? whyField('What was wrong with the earlier one') : null, { name: 'words', label: 'Finding', kind: 'area', long: 4000 }, { name: 'values', label: 'Measurements', kind: 'lines', add: 'Add a measurement', cols: [{ name: 'name', label: 'Measured', wide: true, long: 80 }, { name: 'value', label: 'Result', long: 80 }, { name: 'unit', label: 'Unit', long: 30 }, { name: 'range', label: 'Usual range', long: 60 }] }, { name: 'photos', label: 'Pictures', kind: 'photos', hint: 'Such as an X-ray or a printed result' }],
        onDone: again,
    })
    return (
        <Panel title={r?.reqNo || 'Request'} subtitle={a ? `${a.patient.name} (${a.patient.patientNo})` : ''} onClose={closeRecord} actions={a ? <>
            {r.status === 'requested' ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Cancel ${r.reqNo}`, label: 'Cancel the test', danger: true, wide: false, path: 'lab/cancel', fixed: { id: r._id }, intro: 'It comes off the bill.', fields: [whyField()], onDone: again })}>Cancel it</Button> : null}
            {a.results.length ? <Button onClick={print}><IoDownloadOutline /> Print</Button> : null}
            {may.lab && r.status !== 'cancelled' ? <Button variant='primary' onClick={result}>{r.status === 'done' ? 'Correct the result' : 'Enter the result'}</Button> : null}
        </> : null}>
            <Gate from={from} label='Opening the request'>{() => (
                <>
                    <p className='ux-note'>{LOGGED}</p>
                    <Facts rows={[['Test', r.name], ['Question', r.question], ['Asked for', `${r.day}, ${r.askedBy}`], ['Age', ageOf(a.patient.birthDay, data.today)], ['Gender', a.patient.gender], ['Visit', r.visitNo], ['Result on', r.resultDay]]} />
                    <Section title='Results'>{a.results.length ? <Results results={a.results} fileSrc={fileSrc} /> : <p className='ux-note'>None yet.</p>}</Section>
                </>
            )}</Gate>
        </Panel>
    )
}
