import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Empty, Field, Paged, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { Loaded, Table, useAnswer, whyField } from '../Shared/moduleKit'
import { printPapers } from '../../utils/paperPdf'

// Attendance, marks and report cards of one class in one term. The server
// answers only for classes the person teaches, unless they manage students.

const MARKS = [['present', 'Here'], ['late', 'Late'], ['absent', 'Absent'], ['excused', 'Away with leave']]
const count = (day, ...kinds) => day.marks.filter((m) => kinds.includes(m.mark)).length

const cardPaper = (c, company) => ({
    title: 'Report card', no: c.cardNo, company,
    facts: [['Student', `${c.studentName} (${c.studentNo})`], ['Class', c.className], ['Term', c.termName], ['Position', `${c.position} of ${c.classSize}`], ['Average', `${c.average}, grade ${c.grade}`], ['Attendance', c.days ? `${c.present} of ${c.days} days` : 'Not marked'], ['Issued', c.day]],
    tables: [{ title: 'Subjects', heads: ['Subject', ...c.assessments.map((a) => [`${a.name} (${a.most})`]), ['Total'], 'Grade', ['Class average'], ['Position'], 'Remark'], rows: c.rows.map((r) => [r.subject, ...c.assessments.map((a) => r.scores[a.name] ?? '-'), r.total, r.grade, r.classAverage, r.position, r.remark]) }],
    notes: [c.comment ? `Class teacher: ${c.comment}` : '', `Grades: ${c.bands.map((b) => `${b.grade} from ${b.from}`).join(', ')}.`], signatures: [`Class teacher${c.teacherName ? `, ${c.teacherName}` : ''}`, `Head of school${c.headName ? `, ${c.headName}` : ''}`],
})

const ClassWork = ({ page, ask }) => {
    const { data } = page
    const mine = data.classes.filter((c) => c.active !== false && (data.may.people || c.mine))
    const [classId, setClassId] = useKept('workClass', mine[0]?._id || '')
    const [termId, setTermId] = useKept('workTerm', data.term?._id || '')
    const c = mine.find((x) => x._id === classId) || mine[0]
    const term = data.terms.find((t) => t._id === termId) || data.term
    // Asked again after each save, which reloads the page's overview.
    const from = useAnswer(page, 'register', c && term ? { classId: c._id, termId: term._id } : null, data)
    const cards = useAnswer(page, 'cards/list', c && term ? { classId: c._id, termId: term._id } : null, data)
    if (!c || !term) return <Card><Empty title='Nothing to show yet'>{term ? 'You are not down as a teacher of any class. Someone who manages students sets that under Classes and terms.' : 'The terms have to be set up first, under Classes and terms.'}</Empty></Card>
    const both = { classId: c._id, termId: term._id }
    const { assessments } = data.settings
    const mark = (a, was) => ask({
        title: was ? `Attendance on ${was.day}` : 'Mark attendance', label: 'Save the register', path: 'attendance/save', fixed: { classId: c._id }, first: { day: was?.day || data.today, marks: a.students.map((s) => ({ id: s.id, name: `${s.name} (${s.no})`, mark: 'present', ...(was?.marks.find((m) => m.studentId === s.id) || {}) })) },
        body: (f) => ({ day: f.day, marks: f.marks.map((m) => ({ studentId: m.id, mark: m.mark, note: m.note })) }),
        fields: [{ name: 'day', label: 'Day', kind: 'date', need: true, min: term.startDay, max: data.today < term.endDay ? data.today : term.endDay, off: !!was }, { name: 'marks', label: c.title, kind: 'lines', fixed: true, cols: [{ name: 'name', wide: true, of: (l) => ({ words: l.name }) }, { name: 'mark', label: 'Mark', kind: 'select', blank: false, options: MARKS }, { name: 'note', label: 'Note', long: 200 }] }],
    })
    const enter = (a, subject) => ask({
        title: `${subject}, ${c.title}`, label: 'Save the marks', path: 'grades/save', fixed: { ...both, subject }, first: { rows: a.students.map((s) => { const g = a.grades.find((x) => x.studentId === s.id && x.subject === subject); return { id: s.id, name: `${s.name} (${s.no})`, ...Object.fromEntries(assessments.map((x, i) => [`s${i}`, g?.scores?.[x.name] ?? ''])) } }) },
        body: (f) => ({ rows: f.rows.map((r) => ({ studentId: r.id, scores: Object.fromEntries(assessments.map((x, i) => [x.name, r[`s${i}`]])) })) }),
        fields: [{ name: 'rows', label: 'Marks', kind: 'lines', fixed: true, hint: 'Leave a box empty where there is no mark.', cols: [{ name: 'name', wide: true, of: (l) => ({ words: l.name }) }, ...assessments.map((x, i) => ({ name: `s${i}`, label: `${x.name} (${x.most})`, kind: 'number', max: x.most }))] }],
    })
    const issue = (a) => ask({
        title: `Report cards for ${c.title}`, label: 'Issue the report cards', path: 'cards/make', fixed: both, first: { day: data.today, comments: a.students.map((s) => ({ id: s.id, name: `${s.name} (${s.no})` })) }, body: (f) => ({ day: f.day, anyway: f.anyway, comments: f.comments.map((x) => ({ studentId: x.id, words: x.words })) }),
        intro: 'Averages, positions and attendance are worked out now and stay as they are on the card. Marks are locked until the cards are reopened.',
        fields: [{ name: 'day', label: 'Issued on', kind: 'date', need: true, max: data.today }, { name: 'comments', label: 'Class teacher’s comments', kind: 'lines', fixed: true, cols: [{ name: 'name', of: (l) => ({ words: l.name }) }, { name: 'words', label: 'Comment', wide: true, long: 400 }] }, { name: 'anyway', label: 'Issue without the subjects that have no marks', kind: 'tick' }],
    })
    const print = (list) => printPapers(list.map((x) => cardPaper(x, page.companyInfo)), { title: list.length > 1 ? 'Report cards' : 'Report card', no: list.length > 1 ? `${c.title} ${term.name}` : list[0].cardNo, company: page.companyInfo })
    const choose = (
        <div className='ux-toolbar'>
            <Field label='Class'><select value={c._id} onChange={(e) => setClassId(e.target.value)}>{mine.map((x) => <option key={x._id} value={x._id}>{x.title}</option>)}</select></Field>
            <Field label='Term'><select value={term._id} onChange={(e) => setTermId(e.target.value)}>{data.terms.map((t) => <option key={t._id} value={t._id}>{`${t.name}, ${t.session}`}</option>)}</select></Field>
        </div>
    )
    return (
        <>
            {choose}
            <Loaded from={from} label={`Loading ${c.title}`}>{(a) => (
                <>
                    <Card flush title='Attendance' actions={a.students.length ? <Button variant='primary' onClick={() => mark(a)}>Mark attendance</Button> : null}>
                        {a.days.length ? <Paged rows={a.days} label='days marked' size={10}>{(shown) => <Table heads={['Day', ['Here'], ['Late'], ['Away'], '']} rows={shown.map((d) => ({ key: d._id, cells: [d.day, [count(d, 'present')], [count(d, 'late')], [count(d, 'absent', 'excused')], <Button small onClick={() => mark(a, d)}>Correct</Button>] }))} />}</Paged> : <Empty title='No day is marked yet'>{a.students.length ? 'Mark the class each school day.' : 'No one is enrolled in this class.'}</Empty>}
                    </Card>
                    <Card flush title='Marks' description={a.issued ? 'Report cards are out, so marks are locked.' : ''}>
                        {a.subjects.length ? <Paged rows={a.subjects} label='subjects'>{(shown) => <Table heads={['Subject', 'Taught by', ['Students marked'], '']} rows={shown.map((s) => ({ key: s.name, cells: [s.name, s.teacherName || c.teacherName || '-', [`${a.grades.filter((g) => g.subject === s.name).length} of ${a.students.length}`], s.mayMark && !a.issued && a.students.length ? <Button small onClick={() => enter(a, s.name)}>Enter marks</Button> : ''] }))} />}</Paged> : <Empty title='No subjects yet'>Add them to the class under Classes and terms.</Empty>}
                    </Card>
                    <Loaded from={cards} label='Loading report cards'>{(list) => (
                        <Card flush title='Report cards' actions={<>{list.cards.length ? <Button onClick={() => print(list.cards)}><IoDownloadOutline /> Print all</Button> : null}{list.cards.length && data.may.people ? <Button onClick={() => ask({ title: 'Reopen report cards', label: 'Reopen them', path: 'cards/reopen', wide: false, fixed: both, intro: 'Marks open again. The cards already issued stay on record as replaced.', fields: [whyField()] })}>Reopen</Button> : null}{!list.cards.length && a.grades.length && (data.may.people || c.teacherId === data.self) ? <Button variant='primary' onClick={() => issue(a)}>Issue report cards</Button> : null}</>}>
                            {list.cards.length ? <Paged rows={list.cards} label='report cards'>{(shown) => <Table heads={['Card', 'Student', ['Position'], ['Average'], 'Grade', ['Days here'], '']} rows={shown.map((x) => ({ key: x._id, cells: [x.cardNo, `${x.studentName} (${x.studentNo})`, [`${x.position} of ${x.classSize}`], [x.average], <Tag>{x.grade}</Tag>, [x.days ? `${x.present} of ${x.days}` : '-'], <Button small onClick={() => print([x])}>Print</Button>] }))} />}</Paged> : <Empty title='No report cards yet'>Enter the marks of the term, then issue them.</Empty>}
                        </Card>
                    )}</Loaded>
                </>
            )}</Loaded>
        </>
    )
}

export default ClassWork
