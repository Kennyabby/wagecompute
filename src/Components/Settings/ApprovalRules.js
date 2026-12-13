import { useState } from 'react'
import { IoAdd, IoTrash } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, Notice, Paged, SectionHead, Switch } from '../Shared/ui/kit'

// Modules whose approved postings the server can post on its own once the
// final approver approves (wageserver/UserModule/Approvals/autoPost.js), and
// what they are called in the switch's explanation.
const AUTO_POST_MODULES = {
    expense: 'expenses',
    purchase: 'purchases (recorded awaiting receipt, as when posted by hand)',
    accommodation: 'accommodation payments',
    sales: 'sales days, debt recoveries, rentals and products added to a posted sales day',
    inventory: 'internal transfers',
    attendance: 'monthly attendance',
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

const ApprovalRules = ({ config, canEdit, onModule, onApprover, onRemoveApprover, onSave }) => {
    // An in-app dialog, since the desktop app does not show window.prompt.
    const [adding, setAdding] = useState(null) // { moduleName, value }
    const [added, setAdded] = useState(null) // the last one added, to open its page
    const confirmAdd = () => {
        const approverId = (adding?.value || '').trim()
        if (approverId) {
            onApprover(adding.moduleName, approverId, 'sections', 'all')
            setAdded({ moduleName: adding.moduleName, find: ([id]) => id === approverId })
        }
        setAdding(null)
    }

    return (
        <>
            <SectionHead
                sticky
                title='Approval Rules'
                description={<>Configure approvers, approval ranks, and protected sections per module. Sections are comma-separated, for example: <b>posttransfer, all</b>.</>}
                actions={<Button variant='primary' onClick={onSave} disabled={!canEdit}>Save Approval Rules</Button>}
            />
            {!canEdit && <Notice tone='warn' title='Restricted Area'>Only admins or users with configure_approvals can edit this section.</Notice>}
            {Object.entries(config.modules || {}).map(([moduleName, moduleConfig]) => {
                const approvers = Object.entries(moduleConfig.approverIds || {})
                return (
                    <Card
                        key={moduleName}
                        className='settings-gap settings-approval-rule'
                        title={moduleName.charAt(0).toUpperCase() + moduleName.slice(1)}
                        description={plural(approvers.length, 'approver')}
                        actions={canEdit ? <Button small onClick={() => setAdding({ moduleName, value: '' })}><IoAdd /> Add Approver</Button> : null}
                        flush
                    >
                        <div className='ux-card-body'>
                            <div className='ux-grid settings-narrow'>
                                <Field label='Approval Type'>
                                    <select value={moduleConfig.type || 'rank'} onChange={(event) => onModule(moduleName, 'type', event.target.value)} disabled={!canEdit}>
                                        <option value='rank'>Rank</option>
                                    </select>
                                </Field>
                                <Field label='Final Level'>
                                    <input type='number' value={moduleConfig.finalLevel ?? 0} onChange={(event) => onModule(moduleName, 'finalLevel', event.target.value)} disabled={!canEdit} />
                                </Field>
                            </div>
                            {AUTO_POST_MODULES[moduleName] && (
                                <Switch
                                    label='Post automatically after final approval'
                                    hint={`On: ${AUTO_POST_MODULES[moduleName]} are posted the moment the final approver approves them, recorded as the requester's own post, and leave every pending list. If posting fails (for example, not enough funds on the payment method), the approval stays approved with the reason and can be posted by hand. Off: once approved, the requester, an admin or someone with the posting permission posts it.`}
                                    aria-label={`Post ${moduleName} automatically after final approval`}
                                    checked={moduleConfig.autoPostOnFinalApproval === true}
                                    onChange={(event) => onModule(moduleName, 'autoPostOnFinalApproval', event.target.checked)}
                                    disabled={!canEdit}
                                />
                            )}
                        </div>
                        {approvers.length ? (
                            <Paged rows={approvers} label={`${moduleName} approvers`} size={10} show={added?.moduleName === moduleName ? added : undefined}>{(shown) => <table className='ux-table settings-approvers'>
                                <thead><tr><th>Approver</th><th>Rank</th><th>Sections</th>{canEdit ? <th aria-label='Remove' /> : null}</tr></thead>
                                <tbody>
                                    {shown.map(([approverId, approver]) => (
                                        <tr key={approverId}>
                                            <td><span className='settings-long'>{approverId}</span></td>
                                            <td data-label='Rank'><input className='ux-input' type='number' aria-label={`Rank of ${approverId}`} value={approver.rank ?? 0} onChange={(event) => onApprover(moduleName, approverId, 'rank', event.target.value)} disabled={!canEdit} /></td>
                                            <td data-label='Sections'><SectionsInput label={`Sections for ${approverId}`} sections={approver.sections} onChange={(value) => onApprover(moduleName, approverId, 'sections', value)} disabled={!canEdit} /></td>
                                            {canEdit ? <td className='is-end'><Button variant='quiet' small iconOnly aria-label={`Remove ${approverId}`} title='Remove approver' onClick={() => onRemoveApprover(moduleName, approverId)}><IoTrash /></Button></td> : null}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>}</Paged>
                        ) : <Empty>No approvers for this module yet.</Empty>}
                    </Card>
                )
            })}

            {adding && (
                <Dialog
                    title='Add Approver'
                    onClose={() => setAdding(null)}
                    onSubmit={confirmAdd}
                    footer={<><Button onClick={() => setAdding(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!adding.value.trim()}>Add</Button></>}
                >
                    <Field label='Employee ID or email'>
                        <input type='text' autoFocus value={adding.value} placeholder='e.g. jane@company.com' onChange={(event) => setAdding((prev) => ({ ...prev, value: event.target.value }))} />
                    </Field>
                </Dialog>
            )}
        </>
    )
}

// Keeps what is being typed. The saved value is a list, and writing that list
// back into the box after each key removed a comma the moment it was typed,
// so a second section could not be added.
const SectionsInput = ({ label, sections, onChange, disabled }) => {
    const [typed, setTyped] = useState(null)
    return (
        <input
            className='ux-input'
            aria-label={label}
            value={typed ?? (sections || []).join(', ')}
            onChange={(event) => { setTyped(event.target.value); onChange(event.target.value) }}
            onBlur={() => setTyped(null)}
            disabled={disabled}
        />
    )
}

export default ApprovalRules
