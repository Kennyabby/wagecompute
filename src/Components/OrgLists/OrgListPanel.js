import { useState } from 'react'
import { useKept } from '../Shared/ui/place'
import { Button, Dialog, Empty, Field, Notice, Paged, SlideOver, Tabs } from '../Shared/ui/kit'
import Avatar from '../Shared/lists/Avatar'
import { nameOf, showDate } from '../Employees/employeeFields'
import { MAX_DESCRIPTION, MAX_NAME, addedText, peopleText } from './orgLists'

const People = ({ kind, people, left, keepAs, photoOf, openPerson }) => (
    <Paged rows={people} size={10} label='people' keepAs={keepAs}>{(shown) => (
        <table className='ux-table'>
            <thead><tr><th>Employee</th><th>ID</th><th>{kind.Other}</th><th>{left ? 'Dismissed' : 'Hired'}</th></tr></thead>
            <tbody>
                {shown.map((person) => {
                    const name = nameOf(person) || 'Unnamed employee'
                    // Missing for someone who may not open the Employees page.
                    const open = openPerson(person)
                    return (
                        <tr key={person.i_d} className={open ? 'is-link' : undefined} onClick={open}>
                            <td><div className='ux-person'><Avatar name={name} photo={photoOf(person)} />{open ? <button type='button' className='ux-row-button' title='Open their employee record'>{name}</button> : <span>{name}</span>}</div></td>
                            <td data-label='ID' className='ux-id'>{person.i_d}</td>
                            <td data-label={kind.Other}>{person[kind.other] || '-'}</td>
                            <td data-label={left ? 'Dismissed' : 'Hired'} className='ux-date'>{showDate(left ? person.dismissalDate : person.hiredDate) || '-'}</td>
                        </tr>
                    )
                })}
            </tbody>
        </table>
    )}</Paged>
)

/** One department or position: read it, change it, or add a new one. */
const OrgListPanel = ({
    kind, row, fields, isNew, editing, changed, saving, status, problem, peopleKnown, photoOf, openPerson,
    onField, onEdit, onDiscard, onSave, onCheckDelete, onDelete, onClose,
}) => {
    const [side, setSide] = useKept(row ? `side ${row.id}` : '', 'here')
    const [asking, setAsking] = useState('')
    // null while the server looks for records that use it.
    const [verdict, setVerdict] = useState(null)
    const name = isNew ? fields.name : row.name
    const held = row ? row.here.length + row.left.length : 0
    const willMove = editing && held > 0 && !row.twice && fields.name.trim() && fields.name.trim() !== row.name

    const askDelete = async () => {
        setVerdict(null)
        setAsking('delete')
        const resp = await onCheckDelete()
        setVerdict(resp.err || resp.allowed === undefined ? { failed: true, reason: resp.mess || 'It could not be checked. Please try again.' } : resp)
    }
    const leave = (then) => { if (editing && changed) setAsking(then); else if (then === 'close') onClose(); else onDiscard() }

    return (
        <>
            <SlideOver
                wide
                className='org-panel'
                title={isNew ? `Add ${kind.one}` : (name || `Unnamed ${kind.one}`)}
                subtitle={isNew ? 'Its ID is given when you save.' : (row.documentNo || 'No ID')}
                onClose={() => { if (!saving) leave('close') }}
                footer={editing ? (
                    <>
                        {!isNew ? <Button variant='danger' className='ux-push' disabled={saving} onClick={askDelete}>Delete</Button> : null}
                        <Button disabled={saving} onClick={() => leave(isNew ? 'close' : 'discard')}>{isNew ? 'Cancel' : 'Discard'}</Button>
                        <Button variant='primary' disabled={saving} onClick={onSave}>{saving ? 'Saving...' : `Save ${kind.One}`}</Button>
                    </>
                ) : (
                    <><Button onClick={onClose}>Close</Button><Button variant='primary' onClick={onEdit}>Edit</Button></>
                )}
            >
                {problem || status ? <div className='ux-message'><Notice tone={problem ? 'warn' : 'plain'} title={problem ? 'This needs your attention' : ''}><span role='status'>{problem || status}</span></Notice></div> : null}
                {row?.twice ? <div className='ux-message'><Notice tone='warn' title='This name is on the list twice'>Delete the one you do not need. The people stay with the other.</Notice></div> : null}
                {editing ? (
                    <fieldset className='ux-form' disabled={saving}>
                        <div className='ux-grid'>
                            <Field wide label={`${kind.One} name`} hint={willMove ? `Saving also changes it for ${peopleText(held)} with the old name on their record.` : undefined}>
                                <input name='name' maxLength={MAX_NAME} autoComplete='off' value={fields.name} onChange={onField} />
                            </Field>
                            <Field wide label='Description' hint={`Optional. ${fields.description.length} of ${MAX_DESCRIPTION} characters.`}>
                                <textarea name='description' rows={4} maxLength={MAX_DESCRIPTION} value={fields.description} onChange={onField} />
                            </Field>
                        </div>
                    </fieldset>
                ) : (
                    <>
                        <dl className='ux-facts'>
                            <div><dt>ID</dt><dd>{row.documentNo || <span className='ux-muted'>Not given</span>}</dd></div>
                            <div><dt>Added</dt><dd>{addedText(row) || <span className='ux-muted'>Not recorded</span>}{row.entry.createdBy ? ` by ${row.entry.createdBy}` : ''}</dd></div>
                            <div className='is-wide'><dt>Description</dt><dd className='org-description'>{row.description || <span className='ux-muted'>None yet</span>}</dd></div>
                            {row.entry.lastUpdatedAt ? <div className='is-wide'><dt>Last changed</dt><dd>{showDate(row.entry.lastUpdatedAt)}{row.entry.lastUpdatedBy ? ` by ${row.entry.lastUpdatedBy}` : ''}</dd></div> : null}
                        </dl>
                        <section className='org-people'>
                            <h3 className='ux-section'>People</h3>
                            {!peopleKnown ? <p className='ux-note'>The employees have not loaded, so nobody is listed here yet.</p> : (
                                <>
                                    <Tabs label='People here now or who left' items={[{ key: 'here', label: `Here now (${row.here.length})` }, { key: 'left', label: `Left (${row.left.length})` }]} value={side} onChange={setSide} />
                                    <div className='ux-card'>
                                        {row[side].length ? <People key={side} kind={kind} people={row[side]} left={side === 'left'} keepAs={`people ${row.id} ${side}`} photoOf={photoOf} openPerson={openPerson} /> : (
                                            <Empty title={side === 'left' ? 'Nobody who left had it' : `Nobody has this ${kind.one} now`}>
                                                {side === 'left' ? null : 'It is chosen on a person\'s record, on the Employees page.'}
                                            </Empty>
                                        )}
                                    </div>
                                </>
                            )}
                        </section>
                    </>
                )}
            </SlideOver>
            {asking === 'delete' ? (
                <Dialog
                    title={verdict && !verdict.allowed ? `${name} cannot be deleted` : `Delete ${name}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { if (verdict?.allowed) { setAsking(''); onDelete() } }}
                    footer={verdict && !verdict.allowed ? (
                        <>
                            {verdict.failed ? <Button onClick={askDelete}>Try again</Button> : null}
                            <Button variant='primary' onClick={() => setAsking('')}>Close</Button>
                        </>
                    ) : (
                        <>
                            <Button onClick={() => setAsking('')}>Keep</Button>
                            <Button variant='danger' type='submit' disabled={!verdict}>{verdict ? `Delete ${kind.one}` : 'Checking...'}</Button>
                        </>
                    )}
                >
                    {!verdict ? <p role='status'>Checking whether any employee or attendance record uses it...</p>
                        : verdict.allowed ? <p role='status'>{row.twice ? `The other ${row.name} stays on the list, with its people.` : 'No employee or attendance record uses it.'} This one is removed for good and cannot be brought back.</p>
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
                    <p>The changes have not been saved.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default OrgListPanel
