import { Fragment, useEffect, useState } from 'react'
import { IoDocumentTextOutline } from 'react-icons/io5'
import { Button, Card, Empty, LoadFailed, Loading, Notice, Tabs, TableRoom } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import Avatar from '../Shared/lists/Avatar'
import { MyAttendance } from './HrmAttendance'
import HrmLeave from './HrmLeave'
import HrmLoans from './HrmLoans'
import { MyPayslips, MyPension } from './HrmPayslips'
import { GROUPS } from './hrmEmployeeFields'
import { naira, openDocument, showDay } from './hrmShared'

// My HR (plan 7.8, U1): everything HRM holds about the signed-in person. Each
// part calls a self route that reads who they are from the login, so nothing
// on this page can be pointed at anyone else.

// Names for the fields that hold an id; the server sends the name beside it.
const NAMED = { level: 'levelName', housingLevel: 'housingLevelName', workLocation: 'workLocationName', bank: 'bankName' }
const DATES = new Set(['dateOfBirth', 'hiredDate', 'payeStart', 'pensionStart', 'companyPensionStart'])
const SKIP = new Set(['emailid'])

const valueOf = (employee, field) => {
    const raw = employee[NAMED[field.name] || field.name]
    if (raw === undefined || raw === null || raw === '') return ''
    return DATES.has(field.name) ? showDay(raw) : String(raw)
}

const Profile = ({ ask, fileSrc }) => {
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [opening, setOpening] = useState('')
    const [problem, setProblem] = useState('')
    const fetchIt = () => {
        setFailed('')
        ask('hrm/self/profile', {}).then((resp) => (resp.err ? setFailed(resp.mess || 'Your record could not be loaded.') : setData(resp)))
    }
    useEffect(fetchIt, []) // eslint-disable-line react-hooks/exhaustive-deps
    const open = async (document) => {
        setOpening(document.id)
        setProblem('')
        const resp = await ask('hrm/documents/open', { id: document.id })
        setOpening('')
        if (resp.err || !resp.data) setProblem(resp.mess || 'The document could not be opened.')
        else openDocument(resp)
    }
    if (failed) return <Card><LoadFailed onRetry={fetchIt}>{failed}</LoadFailed></Card>
    if (!data) return <Card><Loading label='Loading your record' rows={6} /></Card>
    if (!data.linked) return <Card><Empty title='Your login is not linked to an employee record'>Ask HR to put your staff number or email ID on your employee record.</Empty></Card>
    const { employee, salary, documents } = data
    const photo = employee.profilePhotoId && fileSrc ? fileSrc(employee.profilePhotoId, 'small') : ''
    return (
        <>
            <Card>
                <div className='hrm-me-head'>
                    <Avatar name={employee.name} photo={photo} large />
                    <div>
                        <h3 className='hrm-subhead'>{employee.name} ({employee.i_d})</h3>
                        <p className='ux-note'>{[employee.position, employee.department, employee.workLocationName].filter(Boolean).join(', ') || 'No position recorded yet'}</p>
                    </div>
                    {salary ? <div className='hrm-me-pay'><span className='ux-note'>Monthly gross</span><strong>{naira(salary.gross)}</strong></div> : null}
                </div>
                <p className='hrm-note'>If something here is wrong, tell HR. Only HR can change your record, so a mistake gets fixed in one place.</p>
            </Card>
            {GROUPS.map(([title, fields]) => {
                const shown = fields.filter((field) => !SKIP.has(field.name) && valueOf(employee, field))
                if (!shown.length) return null
                return (
                    <Card key={title} title={title}>
                        <dl className='hrm-facts'>
                            {shown.map((field) => <Fragment key={field.name}><dt>{field.label}</dt><dd>{valueOf(employee, field)}</dd></Fragment>)}
                        </dl>
                    </Card>
                )
            })}
            {salary?.components && Object.keys(salary.components).length ? (
                <Card title='Salary breakdown' description={salary.effectiveDate ? `In force from ${showDay(salary.effectiveDate)}.` : undefined}>
                    <dl className='hrm-facts'>
                        {Object.entries(salary.components).filter(([, value]) => Number(value)).map(([key, value]) => <Fragment key={key}><dt>{key[0].toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()}</dt><dd>{naira(value)}</dd></Fragment>)}
                    </dl>
                </Card>
            ) : null}
            <Card title='My documents'>
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {!documents.length ? <Empty title='No documents yet'>Documents HR files for you, such as your offer letter, show here.</Empty> : (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Document</th><th>Kind</th><th>Added</th><th>Expires</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                            <tbody>{documents.map((document) => (
                                <tr key={document.id}>
                                    <td>{document.name}</td><td>{document.docTypeName || '-'}</td><td>{showDay(document.uploadedAt)}</td><td>{document.expiresOn ? showDay(document.expiresOn) : '-'}</td>
                                    <td><Button small disabled={opening === document.id} onClick={() => open(document)}><IoDocumentTextOutline aria-hidden='true' /> {opening === document.id ? 'Opening' : 'Open'}</Button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}
            </Card>
        </>
    )
}

const PARTS = [
    { key: 'profile', label: 'My record' },
    { key: 'payslips', label: 'Payslips' },
    { key: 'attendance', label: 'Attendance' },
    { key: 'leave', label: 'Leave' },
    { key: 'loans', label: 'Loans' },
    { key: 'pension', label: 'Pension' },
]

const HrmMyHR = ({ me, ask, say, fileSrc, company, logoUrl }) => {
    const [part, setPart] = useKept('my.part', 'profile')
    const current = PARTS.some((item) => item.key === part) ? part : 'profile'
    // Leave and Loans are shared with the HR tabs. Here they get the person as
    // staff only, so a manager sees their own requests without the buttons for
    // filing for others. The server checks every action either way.
    const self = { ...me, superAdmin: false, keys: [], roles: ['employee'] }
    if (!me.employee) return <Card><Empty title='My HR is for staff with an employee record'>Your login is not linked to one. Ask HR to put your staff number or email ID on your employee record.</Empty></Card>
    return (
        <div className='hrm-me'>
            <Tabs label='My HR' items={PARTS} value={current} onChange={setPart} />
            {current === 'profile' ? <Profile ask={ask} fileSrc={fileSrc} />
                : current === 'payslips' ? <MyPayslips ask={ask} />
                    : current === 'attendance' ? <MyAttendance ask={ask} company={company} logoUrl={logoUrl} />
                        : current === 'leave' ? <HrmLeave me={self} ask={ask} say={say} only='mine' />
                            : current === 'loans' ? <HrmLoans me={self} ask={ask} say={say} only='mine' />
                                : <MyPension ask={ask} />}
        </div>
    )
}

export default HrmMyHR
