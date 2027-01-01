import { useState } from 'react'
import { IoArrowBack, IoPrintOutline } from 'react-icons/io5'
import { Button, Dialog, Field, Notice, Picture, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import Avatar from '../Shared/lists/Avatar'
import { useKept } from '../Shared/ui/place'
import { TABS, isDismissed, nameOf, naira, photoField, showDate } from './employeeFields'
import { DOCUMENTS } from './employeeDocuments'
import { useStaffDebt } from '../Shared/staffDebt'

const INPUT = {
    money: { type: 'number', min: '0', inputMode: 'decimal' },
    number: { type: 'number', min: '0' },
    // Not a number box: those drop leading zeros and change on a scroll.
    digits: { type: 'text', inputMode: 'numeric' },
}

const shownValue = (field, value) => {
    if (value === '' || value === undefined || value === null) return ''
    if (field.type === 'date') return showDate(value)
    if (field.type === 'money') return naira(value)
    return String(value)
}

const EditField = ({ field, value, options, isNew, onField }) => {
    const label = field.label
    if (field.type === 'select') {
        // A value no longer on the list, such as a renamed department, stays chosen.
        const choices = value && !options.includes(value) ? [value, ...options] : options
        return (
            <Field label={label} hint={field.hint} wide={field.wide}>
                <select name={field.name} value={value} onChange={onField}>
                    <option value=''>Select</option>
                    {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                </select>
            </Field>
        )
    }
    return (
        <Field label={label} hint={field.hint} wide={field.wide}>
            <input name={field.name} {...(INPUT[field.type] || { type: field.type || 'text' })} autoComplete='off' value={value} disabled={field.name === 'i_d' && !isNew} onChange={onField} />
        </Field>
    )
}

/**
 * One employee: read it, change it, or add a new one. `photos` are the
 * addresses to show, a picture just chosen before the saved one.
 */
const EmployeePanel = ({
    employee, fields, isNew, editing, canEdit, canSeePay, photos, avatar, pending, choices,
    saving, status, problem, changed,
    onField, onPhoto, onEdit, onDiscard, onSave, onCheckDelete, onDelete, onPrint, from, onBack, onClose, notice = [],
}) => {
    const [tab, setTab] = useKept(isNew ? '' : `tab ${employee.i_d}`, 'basic')
    const [asking, setAsking] = useState('')
    // null while the server looks for records naming this person.
    const [verdict, setVerdict] = useState(null)
    const { shown: staffDebtShown } = useStaffDebt()
    const { photo, fields: every } = TABS.find((entry) => entry.key === tab)
    const list = staffDebtShown ? every : every.filter(({ name }) => !name.startsWith('employeeDebt'))
    const name = nameOf(isNew ? fields : employee)
    const askDelete = async () => {
        setVerdict(null)
        setAsking('delete')
        const resp = await onCheckDelete()
        setVerdict(resp.err || resp.allowed === undefined ? { failed: true, reason: resp.mess || 'Their history could not be checked. Please try again.' } : resp)
    }
    const leave = (then) => { if (editing && changed) setAsking(then); else if (then === 'close') onClose(); else onDiscard() }
    const held = isNew || !employee ? fields : employee
    const visible = list.filter((field) => !field.fixed || Number(held[field.name]))
    const hidesPay = !canSeePay && list.some((field) => field.pay)

    return (
        <>
            <SlideOver
                wide
                className='emp-panel'
                title={isNew ? 'Add employee' : (name || 'Unnamed employee')}
                subtitle={isNew ? 'Only the employee ID is required. The rest can be filled in later.' : [`ID ${employee.i_d}`, employee.position, employee.department].filter(Boolean).join(', ')}
                onClose={() => { if (!saving) leave('close') }}
                footer={editing ? (
                    <>
                        {!isNew ? <Button variant='danger' className='ux-push' disabled={saving} onClick={askDelete}>Delete</Button> : null}
                        <Button disabled={saving} onClick={() => leave(isNew ? 'close' : 'discard')}>{isNew ? 'Cancel' : 'Discard'}</Button>
                        <Button variant='primary' disabled={saving} onClick={onSave}>{saving ? 'Saving...' : 'Save Employee'}</Button>
                    </>
                ) : (
                    <>
                        {from ? <Button className='ux-push' onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        <Button onClick={onClose}>Close</Button>
                        {canEdit ? <Button variant='primary' onClick={onEdit}>Edit</Button> : null}
                    </>
                )}
            >
                {!isNew ? (
                    <div className='emp-top'>
                        <Avatar large name={name} photo={avatar} />
                        <div className='emp-top-text'>
                            {isDismissed(employee)
                                ? <Tag tone='bad'>Dismissed {showDate(employee.dismissalDate)}</Tag>
                                : <Tag tone='good'>Current</Tag>}
                            <span className='ux-note'>{employee.hiredDate ? `Hired ${showDate(employee.hiredDate)}` : 'No hired date on record'}</span>
                        </div>
                        <div className='ux-actions'>
                            {DOCUMENTS.map(([key, label]) => <Button small key={key} onClick={() => onPrint(key)}><IoPrintOutline /> {label}</Button>)}
                        </div>
                    </div>
                ) : null}
                {problem || status ? <div className='ux-message'><Notice tone={problem ? 'warn' : 'plain'} title={problem ? 'This needs your attention' : ''}><span role='status'>{problem || status}</span></Notice></div> : null}
                {notice.length ? <div className='ux-message'><Notice tone='warn' title='Saving this dismissal also changes Approval Rules'>{notice.map((line) => <p key={line}>{line}</p>)}</Notice></div> : null}
                <Tabs label='Parts of the employee record' items={TABS} value={tab} onChange={setTab} />
                {photo ? (
                    <div className='emp-photo'>
                        <Picture src={photos[photo.kind]} alt={photo.label} empty='No photo yet' note={pending[photo.kind] ? 'Uploads when you save' : ''} />
                        {editing ? (
                            <Field label={photo.label} hint='JPG, PNG, WebP or HEIC.'>
                                <input key={`${photo.kind}-${!!pending[photo.kind]}`} type='file' accept='image/*,.heic' disabled={saving} onChange={(event) => onPhoto(event, photo.kind)} />
                            </Field>
                        ) : <span className='ux-note'>{photo.label}{held[photoField(photo.kind, 'Id')] ? '' : '. Choose Edit to add one.'}</span>}
                    </div>
                ) : null}
                {editing ? (
                    <fieldset className='ux-form' disabled={saving}>
                        <div className='ux-grid'>
                            {visible.filter((field) => canSeePay || !field.pay || isNew).map((field) => (field.fixed
                                ? <Field key={field.name} label={field.label}><input disabled value={shownValue(field, held[field.name])} readOnly /></Field>
                                : <EditField key={field.name} field={field} value={fields[field.name] ?? ''} options={field.options || choices[field.from] || []} isNew={isNew} onField={onField} />))}
                        </div>
                    </fieldset>
                ) : (
                    <dl className='ux-facts'>
                        {visible.filter((field) => canSeePay || !field.pay).map((field) => (
                            <div key={field.name} className={field.wide ? 'is-wide' : undefined}>
                                <dt>{field.label}</dt>
                                <dd>{shownValue(field, held[field.name]) || <span className='ux-muted'>Not recorded</span>}</dd>
                            </div>
                        ))}
                    </dl>
                )}
                {hidesPay && !isNew ? <p className='ux-note emp-pay-note'>Salary and bank details are shown to admins only.</p> : null}
            </SlideOver>
            {asking === 'delete' ? (
                <Dialog
                    title={verdict && !verdict.allowed ? `${name || 'This employee'} cannot be deleted` : `Delete ${name || 'this employee'}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { if (verdict?.allowed) { setAsking(''); onDelete() } }}
                    footer={verdict && !verdict.allowed ? (
                        <>
                            {verdict.failed ? <Button onClick={askDelete}>Try again</Button> : <Button onClick={() => { setAsking(''); setTab('hr') }}>Enter a dismissal date</Button>}
                            <Button variant='primary' onClick={() => setAsking('')}>Close</Button>
                        </>
                    ) : (
                        <>
                            <Button onClick={() => setAsking('')}>Keep</Button>
                            <Button variant='danger' type='submit' disabled={!verdict}>{verdict ? 'Delete employee' : 'Checking...'}</Button>
                        </>
                    )}
                >
                    {!verdict ? <p role='status'>Checking whether any sale, payment, attendance or other record names them...</p>
                        : verdict.allowed ? <p role='status'>No record names employee {employee.i_d}, so they can be deleted. Their record is removed for good and cannot be brought back.</p>
                            : <p role='alert'>{verdict.reason}</p>}
                </Dialog>
            ) : null}
            {asking === 'close' || asking === 'discard' ? (
                <Dialog
                    title='Leave without saving?'
                    onClose={() => setAsking('')}
                    onSubmit={() => { const then = asking; setAsking(''); if (then === 'close') onClose(); else onDiscard() }}
                    footer={<><Button onClick={() => setAsking('')}>Keep editing</Button><Button variant='danger' type='submit'>Discard changes</Button></>}
                >
                    <p>The changes to this record have not been saved.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default EmployeePanel
