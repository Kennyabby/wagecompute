import { useEffect } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Field, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, useModulePage } from '../Shared/modulePage'
import { choices, Loaded, ModuleTabs, Open, Panel, plainChoices, Reports, Section, Sub, useAnswer, useAsk, whyField } from '../Shared/moduleKit'
import { printPaper } from '../../utils/paperPdf'
import ClassWork from './ClassWork'

/**
 * School: admissions, classes, term fees, attendance, marks and report cards.
 * What a person sees here is what the server sent them. A teacher gets only
 * their own classes, with no fees and no guardians (wageserver School/school.js).
 */
const STATE = { applied: ['Applied', 'warn'], admitted: ['Offered a place', 'warn'], enrolled: ['Enrolled', 'good'], refused: ['Turned down', ''], left: ['Left', ''], graduated: ['Graduated', ''] }
const DISCOUNT = { waiting: ['Waiting for approval', 'warn'], approved: ['Approved', 'good'], refused: ['Turned down', ''], ended: ['Ended', ''] }
const BILL = { done: ['Billed', 'good'], posting: ['Not finished', 'bad'], failed: ['Not billed', 'bad'], reversed: ['Taken back', ''] }
const tagOf = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const worth = (d) => (d.how === 'percent' ? `${d.value}%` : naira(d.value))

const Account = ({ page, guardian, link }) => {
    const from = useAnswer(page, 'fees/account', { guardianId: guardian._id }, guardian.balance)
    const print = (a) => printPaper({
        title: 'Statement of account', no: guardian.guardianNo, company: page.companyInfo, facts: [['Guardian', `${guardian.name} (${guardian.guardianNo})`], ['Customer number', guardian.customerNo], ['Phone', guardian.phone], ['Up to', page.data.today]],
        tables: [{ heads: ['Day', 'Document', 'For', ['Billed'], ['Paid'], ['Balance']], rows: a.rows.map((r) => [r.day, r.no, r.words, r.debit ? naira(r.debit) : '', r.credit ? naira(r.credit) : '', naira(r.balance)]) }],
        sums: [[a.balance < 0 ? 'Paid ahead' : 'Now owed', naira(Math.abs(a.balance))]],
    })
    return (
        <Loaded from={from} label='Loading the account'>{(a) => (
            <Section title='Account' heads={['Day', 'Document', 'For', ['Billed'], ['Paid'], ['Balance']]} rows={a.rows.map((r, i) => ({ key: i, cells: [r.day, link('business-partners', { doc: r.no }, r.no), <Sub under={r.left > 0 ? `Due ${r.due}, ${naira(r.left)} left` : ''}>{r.words}</Sub>, [r.debit ? naira(r.debit) : ''], [r.credit ? naira(r.credit) : ''], [naira(r.balance)]] }))}>
                {a.rows.length ? <div><Button small onClick={() => print(a)}><IoDownloadOutline /> Statement</Button></div> : <p className='ux-note'>Nothing has been billed yet.</p>}
            </Section>
        )}</Loaded>
    )
}

const Preview = ({ page, termId, classId }) => {
    const from = useAnswer(page, 'fees/preview', termId && classId ? { termId, classId } : null)
    if (!termId || !classId) return null
    return <Loaded from={from} label='Working out the bills'>{(a) => <Section title={`${a.ready} to bill, ${naira(a.total)}`} heads={['Student', 'Guardian', ['Fees'], ['Discount'], ['To pay'], '']} rows={a.rows.map((r) => ({ key: r.id, cells: [r.student, r.guardian || '-', [naira(r.gross)], [r.discount ? naira(r.discount) : '-'], [naira(r.total)], r.stop ? <Tag>{r.stop}</Tag> : <Tag tone='good'>Will be billed</Tag>] }))}>{a.rows.length ? null : <p className='ux-note'>No one is enrolled in this class.</p>}</Section>}</Loaded>
}

const School = () => {
    const page = useModulePage('school', 'School')
    const { data, who, link } = page
    const { asked, from, back } = useAskedFor('open')
    const [at, setAt] = useKept('open', null)
    const [reportTerm, setReportTerm] = useKept('reportTerm', null)
    const [ask, form] = useAsk(page)
    const may = data?.may || {}
    const LISTS = data ? { student: [data.students, 'studentNo'], guardian: [data.guardians, 'guardianNo'], bill: [data.bills, 'billNo'], discount: [data.discounts, 'discountNo'] } : {}
    useEffect(() => {
        const hit = asked && Object.entries(LISTS).map(([kind, [list, no]]) => [kind, list.find((x) => [x._id, x[no], x.invoiceNo].includes(asked))]).find(([, x]) => x)
        if (hit) setAt({ kind: hit[0], id: hit[1]._id })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])
    const open = at && LISTS[at.kind]?.[0].find((x) => x._id === at.id)
    const close = () => setAt(null)
    const button = (kind, id, words) => (LISTS[kind][0].some((x) => x._id === id) ? <Open onClick={() => setAt({ kind, id })}>{words}</Open> : words || '-')
    const studentButton = (id, name, no) => button('student', id, `${name} (${no})`)
    const day = (label = 'Day', name = 'day') => ({ name, label, kind: 'date', need: true, max: data.today })
    const classTitle = (id) => data.classes.find((c) => c._id === id)?.title || '-'
    const classOptions = () => data.classes.filter((c) => c.active !== false).map((c) => [c._id, c.title])
    const termOptions = () => data.terms.map((t) => [t._id, `${t.name}, ${t.session}`])
    const staffOptions = () => choices(data.staff)
    const extras = data ? [...new Set(data.schedules.flatMap((s) => s.items.filter((i) => i.optional).map((i) => i.name)))] : []

    // ---------- forms ----------
    const writeGuardian = (was) => ask({
        title: was ? `Change ${was.name}` : 'Add a guardian', label: 'Save the guardian', path: 'guardians/save', fixed: was ? { id: was._id } : {}, first: was || {}, body: ({ name, phone, email, address, relation, occupation }) => ({ name, phone, email, address, relation, occupation }),
        intro: was ? '' : 'A guardian is also a customer, so fees, statements and reminders use the same account.',
        fields: [{ name: 'name', label: 'Full name', need: true }, { name: 'relation', label: 'Relation to the student', long: 40 }, { name: 'phone', label: 'Phone', long: 40 }, { name: 'email', label: 'Email' }, { name: 'occupation', label: 'Occupation', long: 80 }, { name: 'address', label: 'Address', kind: 'area', long: 400 }],
        onDone: (r) => setAt({ kind: 'guardian', id: r.id }),
    })
    const writeStudent = (was) => ask({
        title: was ? `Change ${was.name}` : 'New application', label: was ? 'Save the student' : 'Save the application', path: 'students/save', fixed: was ? { id: was._id } : {}, first: was ? { ...was } : { day: data.today, extras: [] },
        body: (f) => Object.fromEntries(['firstName', 'lastName', 'gender', 'birthDay', 'address', 'health', 'previousSchool', 'guardianId', 'extras', 'classId', 'day'].map((k) => [k, f[k]])),
        fields: [
            { name: 'firstName', label: 'First name', need: true, long: 60 }, { name: 'lastName', label: 'Surname', need: true, long: 60 }, { name: 'gender', label: 'Gender', kind: 'select', options: plainChoices(['Female', 'Male']) }, { name: 'birthDay', label: 'Date of birth', kind: 'date', max: data.today },
            { name: 'guardianId', label: 'Guardian who pays', kind: 'select', options: choices(data.guardians, (g) => `${g.name} (${g.guardianNo})`), hint: 'Add the guardian first if they are not here. It is needed before enrolment.' },
            ...(was ? [] : [{ name: 'classId', label: 'Class applied for', kind: 'select', options: classOptions() }, day('Applied on')]),
            { name: 'previousSchool', label: 'Previous school' }, { name: 'address', label: 'Address', kind: 'area', long: 400 }, { name: 'health', label: 'Health or needs staff should know', kind: 'area' },
            extras.length ? { name: 'extras', label: 'Optional fees they take', kind: 'many', options: plainChoices(extras) } : null,
        ],
        onDone: (r) => setAt({ kind: 'student', id: r.id }),
    })
    const move = (s, to, title, label, more = {}) => ask({
        title: `${title}: ${s.name}`, label, path: 'students/move', fixed: { id: s._id, to }, wide: false, first: { day: data.today, classId: s.classId }, danger: ['refused', 'left'].includes(to),
        fields: [day(), ['admitted', 'enrolled'].includes(to) ? { name: 'classId', label: 'Class', kind: 'select', need: to === 'enrolled', options: classOptions() } : null, ['refused', 'left'].includes(to) ? whyField() : null], ...more,
    })
    const writeClass = (was) => ask({
        title: was ? `Change ${was.title}` : 'New class', label: 'Save the class', path: 'classes/save', fixed: was ? { id: was._id } : {}, first: was ? { ...was, active: was.active !== false, subjects: was.subjects.map((s, i) => ({ ...s, id: i + 1 })) } : { active: true, subjects: [{ id: 1 }], order: data.classes.length + 1 },
        body: (f) => Object.fromEntries(['name', 'arm', 'order', 'teacherId', 'subjects', 'nextClassId', 'capacity', 'active'].map((k) => [k, f[k]])),
        fields: [
            { name: 'name', label: 'Class', need: true, long: 60, hint: 'Such as JSS 1' }, { name: 'arm', label: 'Arm', long: 30, hint: 'Such as A or Gold' }, { name: 'order', label: 'Place in the list', kind: 'number' }, { name: 'capacity', label: 'Most students', kind: 'number', hint: 'Empty for no limit' },
            { name: 'teacherId', label: 'Class teacher', kind: 'select', options: staffOptions() }, { name: 'nextClassId', label: 'Moves up to', kind: 'select', blank: 'Last class', options: data.classes.filter((c) => c._id !== was?._id).map((c) => [c._id, c.title]) },
            { name: 'subjects', label: 'Subjects', kind: 'lines', one: 'subject', add: 'Add a subject', cols: [{ name: 'name', label: 'Subject', wide: true, long: 60 }, { name: 'teacherId', label: 'Taught by', kind: 'select', options: staffOptions() }] },
            { name: 'active', label: 'In use', kind: 'tick' },
        ],
    })
    const writeTerm = (was) => ask({ title: was ? `Change ${was.name}, ${was.session}` : 'New term', label: 'Save the term', path: 'terms/save', wide: false, fixed: was ? { id: was._id } : {}, first: was || { session: data.term?.session || '' }, body: ({ session, name, startDay, endDay }) => ({ session, name, startDay, endDay }), fields: [{ name: 'session', label: 'Session', need: true, long: 9, hint: 'Such as 2026/2027' }, { name: 'name', label: 'Term', need: true, long: 40, hint: 'Such as First term' }, { name: 'startDay', label: 'First day', kind: 'date', need: true }, { name: 'endDay', label: 'Last day', kind: 'date', need: true }] })
    const writeSettings = () => ask({
        title: 'School settings', label: 'Save the settings', path: 'settings/save', first: { ...data.settings, assessments: data.settings.assessments.map((a, i) => ({ ...a, id: i + 1 })), bands: data.settings.bands.map((b, i) => ({ ...b, id: i + 1 })) },
        fields: [
            { name: 'dueDays', label: 'Days a family has to pay', kind: 'number', need: true }, { name: 'passMark', label: 'Pass mark', kind: 'number', need: true }, { name: 'headName', label: 'Head of school', hint: 'Printed on report cards' },
            { name: 'assessments', label: 'Tests and exams', kind: 'lines', one: 'test', add: 'Add a test', hint: 'The marks have to add up to 100.', cols: [{ name: 'name', label: 'Name', wide: true, long: 40 }, { name: 'most', label: 'Out of', kind: 'number' }] },
            { name: 'bands', label: 'Grades', kind: 'lines', one: 'grade', add: 'Add a grade', cols: [{ name: 'from', label: 'From', kind: 'number' }, { name: 'grade', label: 'Grade', long: 10 }, { name: 'remark', label: 'Remark', wide: true, long: 60 }] },
        ],
    })
    const writeFees = (was) => ask({
        title: was ? 'Change these fees' : 'Set fees', label: 'Save the fees', path: 'fees/schedule', fixed: was ? { id: was._id } : {}, first: was ? { termId: was.termId, classIds: was.classIds, items: was.items.map((i, at2) => ({ ...i, id: at2 + 1, optional: i.optional ? 'yes' : '' })) } : { termId: data.term?._id || '', classIds: [], items: [{ id: 1, name: 'Tuition' }] },
        intro: was ? 'Students billed already keep the bill they have.' : '',
        fields: [{ name: 'termId', label: 'Term', kind: 'select', need: true, options: termOptions() }, { name: 'classIds', label: 'Classes', kind: 'many', options: classOptions() }, { name: 'items', label: 'Fees', kind: 'lines', one: 'fee', add: 'Add a fee', cols: [{ name: 'name', label: 'Fee', wide: true, long: 60 }, { name: 'amount', label: 'Amount', kind: 'number' }, { name: 'optional', label: 'Who pays', kind: 'select', blank: 'Everyone', options: [['yes', 'Only those who take it']] }] }],
    })
    const billClass = (classId = '') => ask({
        title: 'Bill a class', label: 'Send the bills', path: 'fees/bill', first: { termId: data.term?._id || '', classId, day: data.today, dueDays: data.settings.dueDays }, intro: 'Each student is billed once for a term. Run it again when someone joins, and only they are billed.',
        fields: (f) => [{ name: 'termId', label: 'Term', kind: 'select', need: true, options: termOptions() }, { name: 'classId', label: 'Class', kind: 'select', need: true, options: classOptions() }, day('Dated'), { name: 'dueDays', label: 'Days to pay', kind: 'number', need: true }, { name: 'see', kind: 'node', node: <Preview page={page} termId={f.termId} classId={f.classId} /> }],
    })
    const pay = (guardianId = '', billId = '') => ask({
        title: 'Take a payment', label: 'Save the payment', path: 'fees/pay', first: { guardianId, billId, day: data.today, amount: data.bills.find((b) => b._id === billId)?.left || '' },
        fields: (f) => {
            const g = data.guardians.find((x) => x._id === f.guardianId)
            const owed = data.bills.filter((b) => b.guardianId === f.guardianId && b.status === 'done' && b.left > 0)
            return [
                { name: 'guardianId', label: 'From', kind: 'select', need: true, options: choices(data.guardians, (x) => `${x.name} (${x.guardianNo})`), also: () => ({ billId: '' }), hint: g ? (g.balance > 0 ? `Owes ${naira(g.balance)}` : g.balance < 0 ? `${naira(-g.balance)} paid ahead` : 'Owes nothing') : '' },
                { name: 'billId', label: 'For which bill', kind: 'select', blank: 'The oldest first', options: owed.map((b) => [b._id, `${b.studentName}, ${b.kind === 'term' ? b.termName : b.lines[0]?.name}: ${naira(b.left)} left`]) },
                { name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'method', label: 'Paid by', kind: 'select', need: true, options: plainChoices(data.methods) }, { name: 'reference', label: 'Receipt or reference', need: !!f.method && f.method.toLowerCase() !== 'cash', long: 80 }, day('Paid on'),
            ]
        },
    })
    const charge = (studentId = '') => ask({ title: 'Charge a student', label: 'Send the bill', path: 'fees/extra', first: { studentId, day: data.today }, intro: 'For something outside the term fees, such as an excursion or a lost book.', fields: [{ name: 'studentId', label: 'Student', kind: 'select', need: true, options: choices(data.students.filter((s) => s.status === 'enrolled'), (s) => `${s.name} (${s.studentNo})`) }, { name: 'name', label: 'What for', need: true, long: 60 }, { name: 'amount', label: 'Amount', kind: 'number', need: true }, day('Dated'), { name: 'note', label: 'Note', kind: 'area', long: 300 }] })
    const discount = (studentId = '') => ask({
        title: 'Discount or scholarship', label: 'Send for approval', path: 'discounts/save', first: { studentId, kind: 'discount', how: 'percent', items: [], termId: '' }, intro: 'It comes off bills once it is approved under Settings, Approval Rules.',
        fields: [{ name: 'studentId', label: 'Student', kind: 'select', need: true, options: choices(data.students.filter((s) => !['left', 'graduated', 'refused'].includes(s.status)), (s) => `${s.name} (${s.studentNo})`) }, { name: 'kind', label: 'Kind', kind: 'select', blank: false, options: [['discount', 'Discount'], ['scholarship', 'Scholarship']] }, { name: 'name', label: 'Name', need: true, long: 80, hint: 'Such as Staff child' }, { name: 'how', label: 'Counted as', kind: 'select', blank: false, options: [['percent', 'A percentage'], ['amount', 'An amount']] }, { name: 'value', label: 'How much', kind: 'number', need: true }, { name: 'termId', label: 'For which term', kind: 'select', blank: 'Every term until it is ended', options: termOptions() }, { name: 'reason', label: 'Why', kind: 'area', need: true }, { name: 'items', label: 'Only off these fees', kind: 'many', hint: 'Choose none to take it off everything.', options: plainChoices([...new Set(data.schedules.flatMap((s) => s.items.map((i) => i.name)))]) }],
        onDone: (r) => setAt({ kind: 'discount', id: r.id }),
    })
    const decide = (d, approve) => ask({ title: `${approve ? 'Approve' : 'Turn down'} ${d.discountNo}`, label: approve ? 'Approve it' : 'Turn it down', danger: !approve, wide: false, path: 'discounts/decide', fixed: { id: d._id, approve }, fields: [{ name: 'note', label: approve ? 'Note' : 'Why', kind: 'area', need: !approve }] })
    const printBill = (b) => printPaper({
        title: 'School fees', no: b.billNo, company: page.companyInfo, facts: [['Student', `${b.studentName} (${b.studentNo})`], ['Class', b.className], ['Term', b.termName], ['Billed to', `${b.guardianName} (${b.customerNo})`], ['Dated', b.postingDate], ['Invoice', b.invoiceNo]],
        tables: [{ heads: ['Fee', ['Amount'], ['Discount'], ['To pay']], rows: b.lines.map((l) => [l.name, naira(l.amount), l.discount ? naira(l.discount) : '', naira(l.amount - l.discount)]) }],
        sums: [['Fees', naira(b.gross)], ...(b.discount ? [['Discount', naira(b.discount)]] : []), ...(b.credited ? [['Taken off since', naira(b.credited)]] : []), ['Left to pay', naira(b.left)]], notes: [b.note],
    })

    // ---------- tabs ----------
    const waiting = (data?.discounts || []).filter((d) => d.canDecide).length
    const seesFees = may.fees
    const tabs = (d) => [
        may.people || may.fees || may.marks ? {
            key: 'students', label: 'Students', rows: d.students, search: ['name', 'studentNo', 'className', 'guardianName'], show: may.people || may.fees ? [['', 'Everyone'], ...Object.entries(STATE).map(([k, [w]]) => [k, w])] : undefined, match: (s, show) => !show || s.status === show,
            heads: ['Student', 'Class', ...(may.people || may.fees ? ['Guardian'] : []), 'State', 'Since'], cells: (s) => [button('student', s._id, `${s.name} (${s.studentNo})`), classTitle(s.classId), ...(may.people || may.fees ? [s.guardianId ? button('guardian', s.guardianId, s.guardianName) : <Tag tone='warn'>None yet</Tag>] : []), tagOf(STATE, s.status), s[`${s.status}Day`] || '-'],
            nothing: may.people ? 'Add an application to begin. Set up classes and terms first.' : 'No one is in your classes yet.', actions: may.people ? <Button variant='primary' onClick={() => writeStudent()}><IoAdd /> New application</Button> : null,
        } : null,
        may.people || may.fees ? { key: 'guardians', label: 'Guardians', rows: d.guardians, search: ['name', 'guardianNo', 'phone', 'email', 'customerNo'], show: seesFees ? [['', 'Everyone'], ['late', 'Payment overdue'], ['owes', 'Owes something']] : undefined, match: (g, show) => !show || (show === 'late' ? g.late > 0 : g.balance > 0), heads: ['Guardian', 'Phone', 'Students', 'Customer', ...(seesFees ? [['Owes'], ['Overdue']] : [])], cells: (g) => [button('guardian', g._id, `${g.name} (${g.guardianNo})`), g.phone || '-', d.students.filter((s) => s.guardianId === g._id).map((s) => s.name).join(', ') || '-', link('business-partners', { customer: g.customerId }, g.customerNo), ...(seesFees ? [[naira(g.balance)], [g.late > 0 ? <Tag tone='bad'>{naira(g.late)}</Tag> : '-']] : [])], nothing: 'Guardians pay the fees. Each one is also a customer.', actions: may.people ? <Button variant='primary' onClick={() => writeGuardian()}><IoAdd /> Add a guardian</Button> : null } : null,
        may.fees ? {
            key: 'fees', label: 'Fees billed', rows: d.bills, search: ['billNo', 'studentName', 'studentNo', 'guardianName', 'className', 'invoiceNo', 'termName'], isVoid: (b) => b.status === 'reversed', show: [['', 'Every bill'], ['left', 'Not fully paid'], ...d.terms.map((t) => [t._id, `${t.name}, ${t.session}`])], match: (b, show) => !show || (show === 'left' ? b.left > 0 : b.termId === show),
            heads: ['Bill', 'Student', 'Class', 'Term', 'Guardian', 'Invoice', 'Dated', ['Billed'], ['Left'], 'State'], cells: (b) => [button('bill', b._id, b.billNo), studentButton(b.studentId, b.studentName, b.studentNo), b.className, <Sub under={b.kind === 'extra' ? b.lines[0]?.name : ''}>{b.termName || '-'}</Sub>, button('guardian', b.guardianId, b.guardianName), b.invoiceNo ? link('business-partners', { doc: b.invoiceNo }, b.invoiceNo) : '-', b.postingDate, [naira(b.total)], [naira(b.left)], tagOf(BILL, b.status)],
            nothing: 'Set the fees for a term, then bill a class.', actions: <><Button onClick={() => charge()}>Charge a student</Button><Button onClick={() => billClass()}>Bill a class</Button><Button variant='primary' onClick={() => pay()}>Take a payment</Button></>,
        } : null,
        may.fees ? { key: 'schedules', label: 'Fees set', rows: d.schedules.map((s) => ({ ...s, search: s.classNames.join(' ') })), search: ['termName', 'search'], heads: ['Term', 'Classes', 'Fees', ['Everyone pays'], ''], cells: (s) => [s.termName, s.classNames.join(', '), s.items.map((i) => `${i.name} ${naira(i.amount)}${i.optional ? ' (optional)' : ''}`).join(', '), [naira(s.total)], <Button small onClick={() => writeFees(s)}>Change</Button>], nothing: 'Say what each class pays in a term.', actions: <Button variant='primary' onClick={() => writeFees()}><IoAdd /> Set fees</Button> } : null,
        may.fees || may.approve ? { key: 'discounts', label: `Discounts${waiting ? ` (${waiting} waiting for you)` : ''}`, name: 'Discounts', rows: d.discounts, search: ['discountNo', 'name', 'studentName', 'studentNo'], show: [['', 'Every discount'], ...Object.entries(DISCOUNT).map(([k, [w]]) => [k, w])], match: (x, show) => !show || x.status === show, heads: ['Discount', 'Student', 'Name', ['Worth'], 'For', 'Asked by', 'State'], cells: (x) => [button('discount', x._id, x.discountNo), studentButton(x.studentId, x.studentName, x.studentNo), <Sub under={x.kind === 'scholarship' ? 'Scholarship' : ''}>{x.name}</Sub>, [worth(x)], x.termName || 'Every term', <Sub under={x.requestedDay}>{who(x.requestedBy)}</Sub>, tagOf(DISCOUNT, x.status)], nothing: 'Discounts and scholarships are approved before they come off a bill.', actions: may.fees ? <Button variant='primary' onClick={() => discount()}><IoAdd /> Ask for a discount</Button> : null } : null,
        may.marks ? { key: 'work', label: 'Class work', body: <ClassWork page={page} ask={ask} /> } : null,
        may.people ? {
            key: 'classes', label: 'Classes and terms', name: 'Classes', rows: d.classes, search: ['title', 'teacherName'], isVoid: (c) => c.active === false,
            above: <Section title='Terms' heads={['Term', 'Session', 'First day', 'Last day', '', '']} rows={d.terms.map((t) => ({ key: t._id, cells: [t.name, t.session, t.startDay, t.endDay, t._id === d.term?._id ? <Tag tone='good'>Now</Tag> : '', <Button small onClick={() => writeTerm(t)}>Change</Button>] }))}>{d.terms.length ? null : <p className='ux-note'>Add the session and its terms first. Enrolment, fees and marks all belong to a term.</p>}<div className='mp-buttons'><Button onClick={() => writeTerm()}><IoAdd /> New term</Button></div></Section>,
            heads: ['Class', 'Class teacher', 'Subjects', ['Students'], ['Takes'], 'Moves up to', ''], cells: (c) => [c.title, c.teacherName || '-', c.subjects.map((s) => s.name).join(', ') || '-', [c.students], [c.capacity || '-'], c.nextClassId ? classTitle(c.nextClassId) : 'Last class', <span className='mp-buttons'><Button small onClick={() => writeClass(c)}>Change</Button>{c.students ? <Button small onClick={() => promote(c)}>Promote</Button> : null}</span>],
            nothing: 'Add each class with its teacher and subjects.', actions: <><Button onClick={writeSettings}>Settings</Button><Button variant='primary' onClick={() => writeClass()}><IoAdd /> New class</Button></>,
        } : null,
        may.people || may.fees ? { key: 'reports', label: 'Reports', body: <Reports page={page} kinds={reports} undated={!!termFor} extra={{ termId: termFor }} tools={<Field label='Term'><select value={termFor} onChange={(e) => setReportTerm(e.target.value)}><option value=''>Between dates</option>{termOptions().map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></Field>} /> } : null,
    ]
    const termFor = reportTerm ?? data?.term?._id ?? ''
    const promote = (c) => {
        const kids = data.students.filter((s) => s.classId === c._id && s.status === 'enrolled')
        const later = data.terms.filter((t) => !data.term || t.session > data.term.session).map((t) => t.session).sort()[0] || ''
        ask({
            title: `Promote ${c.title}`, label: 'Move them', path: 'promote', fixed: { classId: c._id }, first: { session: later, day: data.today, students: kids.map((s) => ({ id: s._id, name: `${s.name} (${s.studentNo})`, to: c.nextClassId ? 'up' : 'graduate' })) }, body: (f) => ({ ...f, students: f.students.map(({ id, to }) => ({ id, to })) }),
            intro: c.nextClassId ? `Those who move up go to ${classTitle(c.nextClassId)}.` : 'This is the last class, so students graduate or repeat.',
            fields: [{ name: 'session', label: 'Into which session', need: true, long: 9, hint: 'Its first term has to be set up already.' }, day('Dated'), { name: 'students', label: 'Students', kind: 'lines', fixed: true, cols: [{ name: 'name', of: (l) => ({ words: l.name }), wide: true }, { name: 'to', label: 'What happens', kind: 'select', blank: 'Leave for now', options: [...(c.nextClassId ? [['up', 'Moves up']] : []), ['repeat', 'Repeats the class'], ['graduate', 'Graduates']] }] }],
        })
    }
    const only = (key) => (a) => !!a[key]
    const reports = {
        ...(may.fees ? {
            collection: { name: 'Fee collection by class', only: only('collection'), rows: (a) => a.collection, totals: ['students', 'charged', 'discount', 'billed', 'collected', 'owed'], columns: [['Class', 'className'], ['Term', 'term'], ['Students', 'students', 'num'], ['Fees', 'charged', 'money'], ['Discounts', 'discount', 'money'], ['Billed', 'billed', 'money'], ['Collected', 'collected', 'money'], ['Owed', 'owed', 'money'], ['Collected', 'rate', 'percent']], nothing: 'No fees were billed.' },
            defaulters: { name: 'Overdue fees', undated: true, note: 'Everything past its due date today', only: only('defaulters'), rows: (a) => a.defaulters, totals: ['owed'], columns: [['Guardian', 'guardian'], ['Phone', 'phone'], ['Students', 'students'], ['Bills', 'invoices', 'num'], ['Owed', 'owed', 'money'], ['Oldest due', 'oldest'], ['Days late', 'days', 'num']], nothing: 'No one is late.' },
            discounts: { name: 'Discounts given', only: only('discounts'), rows: (a) => a.discounts, totals: ['given'], columns: [['Discount', 'discountNo'], ['Name', 'name'], ['Student', 'student'], ['Given', 'given', 'money']] },
        } : {}),
        roll: { name: 'Students by class', undated: true, note: 'Enrolled today', rows: (a) => a.roll, totals: ['students', 'girls', 'boys'], columns: [['Class', 'className'], ['Students', 'students', 'num'], ['Girls', 'girls', 'num'], ['Boys', 'boys', 'num'], ['Takes', 'capacity', 'num', (r) => r.capacity || '-']], nothing: 'No one is enrolled yet.' },
        attendance: { name: 'Attendance by class', rows: (a) => a.attendance, columns: [['Class', 'className'], ['Days marked', 'days', 'num'], ['Here', 'present', 'num'], ['Late', 'late', 'num'], ['Away', 'absent', 'num'], ['Attendance', 'rate', 'percent']] },
        grades: { name: 'Marks by subject', undated: true, note: 'For one term', rows: (a) => a.grades, columns: [['Class', 'className'], ['Subject', 'subject'], ['Students', 'students', 'num'], ['Average', 'average', 'num'], ['Passed', 'passed', 'percent']], nothing: 'Choose a term that has marks.' },
    }

    // ---------- one record ----------
    const panel = () => {
        if (at.kind === 'student') {
            const s = open
            const bills = data.bills.filter((b) => b.studentId === s._id)
            const full = may.people || may.fees
            return (
                <Panel title={`${s.name} (${s.studentNo})`} subtitle={classTitle(s.classId)} onClose={close} actions={<>
                    {may.people && ['applied', 'admitted'].includes(s.status) ? <Button className='ux-push' variant='danger' onClick={() => move(s, 'refused', 'Turn down', 'Turn them down')}>Turn down</Button> : null}
                    {may.people && s.status === 'enrolled' ? <Button className='ux-push' variant='danger' onClick={() => move(s, 'left', 'Has left', 'Save')}>Has left</Button> : null}
                    {may.people ? <Button onClick={() => writeStudent(s)}>Change</Button> : null}
                    {may.people && s.status === 'enrolled' ? <Button onClick={() => ask({ title: `Move ${s.name}`, label: 'Move them', path: 'students/class', wide: false, fixed: { id: s._id }, first: { day: data.today }, fields: [{ name: 'classId', label: 'To which class', kind: 'select', need: true, options: classOptions().filter(([k]) => k !== s.classId) }, day(), whyField()] })}>Change class</Button> : null}
                    {may.fees && s.status === 'enrolled' ? <Button onClick={() => charge(s._id)}>Charge</Button> : null}
                    {may.fees && !['left', 'graduated', 'refused'].includes(s.status) ? <Button onClick={() => discount(s._id)}>Discount</Button> : null}
                    {may.fees && s.guardianId ? <Button onClick={() => pay(s.guardianId)}>Take a payment</Button> : null}
                    {may.people && s.status === 'refused' ? <Button onClick={() => move(s, 'applied', 'Look again', 'Open the application')}>Look again</Button> : null}
                    {may.people && s.status === 'applied' ? <Button variant='primary' onClick={() => move(s, 'admitted', 'Offer a place', 'Offer the place')}>Offer a place</Button> : null}
                    {may.people && ['admitted', 'left'].includes(s.status) ? <Button variant='primary' onClick={() => move(s, 'enrolled', 'Enrol', 'Enrol them')}>Enrol</Button> : null}
                </>}>
                    <Facts rows={[['State', tagOf(STATE, s.status)], ['Class', classTitle(s.classId)], ...(full ? [['Guardian', s.guardianId ? button('guardian', s.guardianId, s.guardianName) : 'None yet. Set one before enrolment.']] : []), ['Gender', s.gender], ['Date of birth', s.birthDay], ['Previous school', s.previousSchool], ['Address', s.address], ['Health or needs', s.health], ['Optional fees', (s.extras || []).join(', ')], ...Object.entries(STATE).map(([k, [w]]) => [`${w} on`, s[`${k}Day`]])]} />
                    {bills.length ? <Section title='Fees' heads={['Bill', 'For', ['Billed'], ['Left'], 'State']} rows={bills.map((b) => ({ key: b._id, void: b.status === 'reversed', cells: [button('bill', b._id, b.billNo), b.kind === 'term' ? b.termName : b.lines[0]?.name, [naira(b.total)], [naira(b.left)], tagOf(BILL, b.status)] }))} /> : null}
                    <History steps={s.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'guardian') {
            const kids = data.students.filter((s) => s.guardianId === open._id)
            return (
                <Panel title={`${open.name} (${open.guardianNo})`} subtitle={open.relation || 'Guardian'} onClose={close} actions={<>{may.people ? <Button onClick={() => writeGuardian(open)}>Change</Button> : null}{may.fees ? <Button variant='primary' onClick={() => pay(open._id)}>Take a payment</Button> : null}</>}>
                    <Facts rows={[['Customer', link('business-partners', { customer: open.customerId }, open.customerNo)], ['Phone', open.phone], ['Email', open.email], ['Occupation', open.occupation], ['Address', open.address], ...(may.fees ? [['Owes', naira(open.balance)], ['Overdue', open.late ? naira(open.late) : '']] : [])]} />
                    <Section title='Students' heads={['Student', 'Class', 'State']} rows={kids.map((s) => ({ key: s._id, cells: [studentButton(s._id, s.name, s.studentNo), classTitle(s.classId), tagOf(STATE, s.status)] }))}>{kids.length ? null : <p className='ux-note'>No student is with this guardian yet.</p>}</Section>
                    {may.fees ? <Account page={page} guardian={open} link={link} /> : null}
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'bill') return (
            <Panel title={open.billNo} subtitle={`${open.studentName} (${open.studentNo}), ${open.className}`} onClose={close} actions={<>
                {open.status === 'done' ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Take back ${open.billNo}`, label: 'Take it back', path: 'fees/reverse', danger: true, wide: false, fixed: { id: open._id }, first: { day: data.today }, intro: 'A credit note takes what is left off the guardian’s account. The bill stays on record.', fields: [day('Dated'), whyField()] })}>Take it back</Button> : null}
                <Button onClick={() => printBill(open)}><IoDownloadOutline /> PDF</Button>
                {open.left > 0 ? <Button variant='primary' onClick={() => pay(open.guardianId, open._id)}>Take a payment</Button> : null}
            </>}>
                <Facts rows={[['State', tagOf(BILL, open.status)], ['Student', studentButton(open.studentId, open.studentName, open.studentNo)], ['Billed to', button('guardian', open.guardianId, open.guardianName)], ['Term', open.termName], ['Dated', open.postingDate], ['Invoice', open.invoiceNo ? link('business-partners', { doc: open.invoiceNo }, open.invoiceNo) : open.error], ['Taken back on', open.reversedDay], ['Credit note', open.creditNo ? link('business-partners', { doc: open.creditNo }, open.creditNo) : ''], ['Left to pay', naira(open.left)], ['Note', open.note]]} />
                <Section title='Fees' heads={['Fee', ['Amount'], ['Discount'], ['To pay']]} rows={[...open.lines.map((l, i) => ({ key: i, cells: [l.name, [naira(l.amount)], [l.discount ? naira(l.discount) : '-'], [naira(l.amount - l.discount)]] })), { key: 'all', cells: [<strong>Total</strong>, [naira(open.gross)], [naira(open.discount)], [<strong>{naira(open.total)}</strong>]] }]} />
                {(open.discounts || []).length || (open.credits || []).length ? <Section title='Discounts' heads={['Discount', 'Name', 'How', ['Amount']]} rows={[...(open.discounts || []).map((x) => ({ key: x.id, cells: [button('discount', x.id, x.no), x.name, 'On the bill', [naira(x.amount)]] })), ...(open.credits || []).map((x) => ({ key: `c${x.id}`, cells: [button('discount', x.id, x.no), x.name, link('business-partners', { doc: x.creditNo }, x.creditNo), [naira(x.amount)]] }))]} /> : null}
                <History steps={open.history} who={who} />
            </Panel>
        )
        const covers = data.bills.filter((b) => b.studentId === open.studentId && b.kind === 'term' && b.status === 'done' && (!open.termId || open.termId === b.termId) && ![...(b.discounts || []), ...(b.credits || [])].some((x) => x.id === open._id))
        return (
            <Panel title={open.discountNo} subtitle={`${open.studentName} (${open.studentNo})`} onClose={close} actions={<>
                {may.fees && ['waiting', 'approved'].includes(open.status) ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `End ${open.discountNo}`, label: 'End it', path: 'discounts/end', danger: true, wide: false, fixed: { id: open._id }, intro: 'Bills it already came off stay as they are.', fields: [whyField()] })}>End it</Button> : null}
                {may.fees && open.status === 'approved' && covers.length ? <Button onClick={() => ask({ title: `Take ${open.discountNo} off a bill`, label: 'Take it off', path: 'discounts/apply', wide: false, fixed: { id: open._id }, first: { billId: covers[0]._id, day: data.today }, intro: 'For a bill sent before the discount was approved. A credit note is posted.', fields: [{ name: 'billId', label: 'Bill', kind: 'select', need: true, options: covers.map((b) => [b._id, `${b.billNo}, ${b.termName}, ${naira(b.total)}`]) }, day('Dated')] })}>Take it off a bill</Button> : null}
                {open.canDecide ? <><Button variant='danger' onClick={() => decide(open, false)}>Turn down</Button><Button variant='primary' onClick={() => decide(open, true)}>Approve</Button></> : null}
            </>}>
                <Facts rows={[['State', tagOf(DISCOUNT, open.status)], ['Student', studentButton(open.studentId, open.studentName, open.studentNo)], ['Name', open.name], ['Kind', open.kind === 'scholarship' ? 'Scholarship' : 'Discount'], ['Worth', worth(open)], ['Off', open.items.join(', ') || 'Everything'], ['For', open.termName || 'Every term until it is ended'], ['Why', open.reason], ['Asked for', `${open.requestedDay}, ${who(open.requestedBy)}`], ['Decision note', open.decisionNote], ['Ended on', open.endedDay]]} />
                <History steps={open.history} who={who} />
            </Panel>
        )
    }
    return (
        <ModuleTabs page={page} title='School' description='Admissions, classes, term fees, attendance, marks and report cards.' tabs={tabs} first='students' from={from} back={back}>
            {open ? panel() : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(School)
