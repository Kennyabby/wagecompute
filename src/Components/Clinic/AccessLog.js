import { useState } from 'react'
import { Button, Card, Empty, Field, Paged, Tag } from '../Shared/ui/kit'
import { timeOf } from '../Shared/modulePage'
import { Downloads, Loaded, Section, Table, useAnswer } from '../Shared/moduleKit'

// Who opened and printed clinical records, and the monthly review of it.

const AccessLog = ({ page, ask }) => {
    const { data, who } = page
    const [draft, setDraft] = useState({ from: `${data.today.slice(0, 8)}01`, to: data.today })
    const [span, setSpan] = useState(draft)
    const from = useAnswer(page, 'access/log', span)
    const last = new Date(Date.parse(`${data.today.slice(0, 8)}01`) - 864e5).toISOString().slice(0, 7)
    const reviewed = data.reviews.some((r) => r.month === last)
    const review = () => ask({ title: 'Review access', label: 'Save the review', path: 'access/review', wide: false, first: { month: reviewed ? data.today.slice(0, 7) : last }, intro: 'Look at who opened records while the patient was not here, then write what you found.', fields: [{ name: 'month', label: 'Month', kind: 'month', need: true, max: data.today.slice(0, 7) }, { name: 'note', label: 'What you found', kind: 'area', need: true, long: 1000 }] })
    const columns = [['When', 'when'], ['Who', 'person'], ['What', 'words'], ['Patient', 'patientNo'], ['Why', 'reason']]
    return (
        <>
            <div className='ux-toolbar'>
                <Field label='From'><input type='date' max={draft.to} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
                <Field label='To'><input type='date' min={draft.from} max={data.today} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
                <Button disabled={!draft.from || !draft.to || draft.to < draft.from} onClick={() => setSpan({ ...draft })}>Show</Button>
                <Button variant='primary' onClick={review}>{`Review ${reviewed ? 'access' : last}`}</Button>
            </div>
            <Loaded from={from} label='Loading the access log'>{(a) => {
                const rows = a.log.map((l) => ({ ...l, when: timeOf(l.at), person: l.name || who(l.by), words: `${l.action === 'printed' ? 'Printed' : 'Opened'}: ${l.what}` }))
                return (
                    <>
                        <Card flush title='By person' description='Away counts records opened while the patient was not checked in.'>{a.people.length ? <Paged rows={a.people} label='people'>{(shown) => <Table heads={['Who', ['Opened'], ['Printed'], ['Patients'], ['Away']]} rows={shown.map((p) => ({ key: p.key, cells: [who(p.who), [p.opened], [p.printed], [p.patients], [p.away ? <Tag tone='warn'>{p.away}</Tag> : 0]] }))} />}</Paged> : <Empty title='No record was opened'>Nothing in these dates.</Empty>}</Card>
                        <Card flush title='Every opening' actions={rows.length ? <Downloads page={page} title='Clinical access log' columns={columns} rows={rows} dates={{ startDate: span.from, endDate: span.to }} /> : null}>{rows.length ? <Paged rows={rows} label='openings'>{(shown) => <Table heads={[...columns.map(([h]) => h), '']} rows={shown.map((r) => ({ key: r._id, cells: [r.when, r.person, r.words, r.patientNo, r.reason || '-', r.noVisit ? <Tag tone='warn'>Patient not here</Tag> : ''] }))} />}</Paged> : <Empty title='No record was opened'>Nothing in these dates.</Empty>}</Card>
                    </>
                )
            }}</Loaded>
            <Section title='Reviews' heads={['Month', 'Done on', 'By', ['Opened'], ['Away'], 'What was found']} rows={data.reviews.map((r) => ({ key: r._id, cells: [r.month, r.day, r.name, [r.opened], [r.away], r.note] }))}>{data.reviews.length ? null : <p className='ux-note'>No month has been reviewed yet.</p>}</Section>
        </>
    )
}

export default AccessLog
