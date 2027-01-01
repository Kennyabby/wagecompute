import { useState } from 'react'
import { IoAdd, IoChevronForward, IoEye, IoEyeOff } from 'react-icons/io5'
import { PASSWORD_HINT } from '../../Resources/passwordRule'
import { Button, Card, Check, Empty, Loading, Field, Notice, Paged, SearchBox, SectionHead, SlideOver, Switch, Tag } from '../Shared/ui/kit'
import SignInDevices from './SignInDevices'
import { permissionFits, permissionLabel } from './permissionLabels'
import { useStaffDebt } from '../Shared/staffDebt'
import { APPROVAL_SECTIONS, MODULE_NAMES, SECTION_NAMES, approvalsLost, describeApprovalChanges, hasWorkflow, isOnWorkflow, moduleOfSection } from '../../Resources/approvalWorkflow'

/** Everyone who can sign in. Picking a person opens their access beside the list. */
export const TeamList = ({ rows, total, query, onQuery, sort, onSort, status = 'active', onStatus, pages, onOpen, onAdd, selectedId }) => (
    <>
        <SectionHead
            title='Team Access'
            description='Who can sign in to this workspace, and what each person can open and do.'
            actions={<Button variant='primary' onClick={onAdd}><IoAdd /> Add Profile</Button>}
        />
        <div className='ux-toolbar'>
            <SearchBox label='Search team by name or ID' value={query} onChange={(event) => onQuery(event.target.value)} />
            <select className='ux-input' aria-label='Show active or inactive logins' value={status} onChange={(event) => onStatus(event.target.value)}>
                <option value='active'>Active (can sign in)</option>
                <option value='inactive'>Not active (sign-in off)</option>
                <option value='all'>Everyone</option>
            </select>
            <select className='ux-input' aria-label='Sort team' value={sort} onChange={(event) => onSort(event.target.value)}>
                <option value='name-asc'>Name, A to Z</option>
                <option value='name-desc'>Name, Z to A</option>
                <option value='id-asc'>ID, ascending</option>
                <option value='id-desc'>ID, descending</option>
            </select>
            <span className='ux-count'>{rows.length === total ? `${total} ${total === 1 ? 'person' : 'people'}` : `${rows.length} of ${total}`}</span>
        </div>
        <Card flush>
            {/* The list always holds at least the person reading it, so an empty one is still loading. */}
            {rows.length === 0 ? (query || status === 'inactive' ? <Empty>{query ? 'No one on the team matches that search.' : 'Every login can sign in. None is turned off.'}</Empty> : <Loading label='Loading the team' rows={4} />) : (
                <Paged rows={rows} label='the team' resetKey={`${query}|${sort}|${status}`}>{(shown) => <table className='ux-table'>
                    <thead><tr><th>Name</th><th>Access level</th><th>Sign-in</th><th className='is-num'>Permissions</th><th>Opens on</th><th aria-label='Open' /></tr></thead>
                    <tbody>
                        {shown.map(({ profile, name, isSuperAdmin }, index) => (
                            <tr key={`${profile.emailid}-${index}`} className={`is-link${selectedId && selectedId === profile.emailid ? ' is-selected' : ''}`} onClick={() => onOpen(profile)}>
                                <td>
                                    <button type='button' className='ux-row-button'>{name}</button>
                                    {name !== String(profile.emailid) ? <small>{profile.emailid}</small> : null}
                                </td>
                                <td data-label='Access level'>{isSuperAdmin ? <Tag tone='info'>Admin</Tag> : <Tag>User</Tag>}</td>
                                <td data-label='Sign-in'>{profile.enableLogin ? <Tag tone='good'>On</Tag> : <Tag tone='warn'>Off</Tag>}</td>
                                <td data-label='Permissions' className='is-num'>{profile.access === 'admin' || (profile.permissions || []).includes('all') ? 'All' : (profile.permissions || []).length}</td>
                                <td data-label='Opens on'>{profile.defaultModule ? (pages.find((page) => page.key === profile.defaultModule)?.label || profile.defaultModule) : 'Automatic'}</td>
                                <td className='is-end settings-chevron'><IoChevronForward aria-hidden='true' /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>}</Paged>
            )}
        </Card>
    </>
)

const PermissionGroup = ({ title, keys, total, held, all, locked = false, locations, onToggle, note, children }) => (
    <div className='settings-permission-group'>
        <div className='ux-block-head'>
            <h4 className='ux-section'>{title}</h4>
            <span className='ux-note'>{all ? total.length : total.filter((key) => held.includes(key)).length} of {total.length} on</span>
        </div>
        {note ? <p className='ux-note settings-group-note'>{note}</p> : null}
        <div className='ux-checks'>
            {keys.map((key) => (
                <Check key={key} value={key} label={permissionLabel(key, locations)} note={key} checked={all || held.includes(key)} disabled={locked} title={locked ? 'This cannot be changed here' : undefined} onChange={onToggle} />
            ))}
        </div>
        {children}
    </div>
)

const BacklogHours = ({ person, details, backlogHours, onField }) => {
    // The grant on record, if this profile already holds it and it has not run out.
    const stored = person && (person.permissions || []).includes('allowBacklogs') && Number(person.backlogExpiresAt) > Date.now() ? person : null
    const hours = Number(details.backlogAccessHours) > 0 ? Number(details.backlogAccessHours) : backlogHours
    const ends = stored ? Number(stored.backlogGrantedAt || 0) + hours * 60 * 60 * 1000 : null
    return (
        <div className='settings-narrow settings-inset'>
            <Field
                label='Backlog access lasts (hours)'
                hint={ends
                    ? `Ends ${new Date(ends).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, then allowBacklogs is unticked by itself. Change the hours to shorten or extend it.`
                    : `Ends ${hours} hours after you save, then allowBacklogs is unticked by itself.`}
            >
                <input type='number' min='1' max='720' name='backlogAccessHours' placeholder={`${backlogHours} (workspace default)`} value={details.backlogAccessHours || ''} onChange={onField} />
            </Field>
        </div>
    )
}

/**
 * One login: add it, or change what it can do. `groups` lists the permissions
 * by heading; the owner-only one is separate because 'all' does not include it.
 */
export const ProfilePanel = ({
    person, employees, currentProfiles, details, onField, onPermission,
    landingChoices, groups, locations, backlogHours, seats, desktop,
    isOwner, isSelf, isAdmin, viewerIsOwner = false, canGiveTwoStep, twoStepOn, onResetTwoStep,
    confirmingDelete, onSave, onDelete, onClose, approvalConfig = null, onOpenApprovals = null,
}) => {
    const [showPass, setShowPass] = useState(false)
    const { shown: staffDebtShown } = useStaffDebt()
    const [query, setQuery] = useState('')
    const fits = (key) => permissionFits(key, query, locations)
    const held = details.permissions
    // A login becoming an admin is saved holding everything ('all'); the
    // owner can narrow an admin afterwards, and the server then holds them to
    // what is ticked. Another admin's profile is the owner's alone to change
    // or remove (owner's rule, 2026-12-20). The owner always holds everything.
    const targetAdmin = !!person && isAdmin
    const becomingAdmin = details.accessLevel === 'admin' && !targetAdmin
    const ownerProfile = !!person && isOwner
    const mayEdit = !person || (!ownerProfile && (!targetAdmin || viewerIsOwner))
    const locked = becomingAdmin || ownerProfile || !mayEdit
    const all = (held.includes('all') && details.accessLevel === 'admin') || becomingAdmin || ownerProfile
    const employee = person && employees.find((entry) => entry.i_d === details.email)
    const personName = employee ? `${employee.firstName} ${employee.lastName}` : (ownerProfile ? 'Super Admin' : details.email)
    const shownGroups = groups.map((group) => ({ ...group, shown: group.keys.filter(fits) })).filter((group) => group.shown.length)
    const showTwoStepGrant = canGiveTwoStep && fits('manage_two_step')
    const canSave = mayEdit

    // An approval checkbox does not approve on its own where Approval Rules
    // already has a workflow for that section (owner's rule, 2026-12-20).
    // Say so, per module, and lead to the card where they can be added.
    // Admins (and 'all') hold every approval permission without ticking
    // anything, and still have to be added to each workflow by hand.
    const login = person?.emailid || details.email
    const everything = all
    const needsWorkflow = Object.entries((everything
        ? Object.values(APPROVAL_SECTIONS).flat()
        : held
            .map((key) => String(key).toLowerCase())
            .filter((key) => key.startsWith('approve_') && key !== 'configure_approvals')
            .map((key) => key.slice('approve_'.length)))
        .filter((section) => {
            const moduleKey = moduleOfSection(section)
            const rules = approvalConfig?.modules?.[moduleKey]
            return moduleKey && hasWorkflow(rules, section) && !isOnWorkflow(rules, section, login)
        })
        .reduce((byModule, section) => ({ ...byModule, [moduleOfSection(section)]: [...(byModule[moduleOfSection(section)] || []), section] }), {}))

    // Said before saving or removing: whatever this person could no longer
    // approve comes off Approval Rules at once (the server does it after the
    // save and reports back what it did).
    const after = person ? {
        access: person.access,
        status: details.accessLevel,
        enableLogin: details.enableLogin,
        permissions: details.accessLevel === 'admin' ? (targetAdmin ? held : [...held, 'all']) : held.filter((key) => key !== 'all'),
    } : null
    const losing = person && mayEdit ? approvalsLost(approvalConfig?.modules, person.emailid, confirmingDelete ? null : after) : []

    let levelHint = ''
    if (person && isOwner) levelHint = 'The workspace owner is always an admin.'
    else if (person && isSelf) levelHint = 'Another admin has to change your own access level.'
    else if (person && details.accessLevel !== (isAdmin ? 'admin' : 'user')) levelHint = 'Saving signs this user out, so the new level applies when they sign in again.'

    const noSeats = seats.epsilonSeats <= 0
    const seatsFull = !person?.aiAccess && seats.usedSeats >= seats.epsilonSeats
    const seatHint = [
        noSeats ? 'No Epsilon AI seats yet. Purchase seats from Settings > Billing, or ask the platform admin to grant some.' : '',
        !noSeats && seatsFull ? `All ${seats.epsilonSeats} seat(s) are in use. Free one up or purchase more before granting this employee access.` : '',
        person?.aiAccess ? 'Locked out of Epsilon until the usage window resets? Only the platform admin can reset that early (Central Admin). This is a deliberate cost control, not something a workspace can bypass on its own.' : '',
    ].filter(Boolean).join(' ')

    return (
        <SlideOver
            wide
            title={person ? personName : 'Create New Profile'}
            subtitle={person ? String(person.emailid) : 'Pick an employee, give them a password and tick what they can do.'}
            onClose={onClose}
            footer={(
                <>
                    {person && mayEdit && !isSelf && (
                        <Button variant='danger' className='ux-push' onClick={onDelete}>{confirmingDelete ? 'Confirm Delete' : 'Remove Profile'}</Button>
                    )}
                    <Button onClick={onClose}>Close</Button>
                    {canSave && <Button variant='primary' onClick={onSave}>Save Changes</Button>}
                </>
            )}
        >
            <div className='ux-block'>
                {losing.length ? <div className='settings-gap-below'><Notice tone='warn' title={confirmingDelete ? 'Removing this profile also changes Approval Rules' : 'Saving also changes Approval Rules'}>{describeApprovalChanges(losing, login).map((line) => <p key={line}>{line}</p>)}</Notice></div> : null}
                {!canSave && <div className='settings-gap-below'><Notice tone='plain'>{ownerProfile ? 'The workspace owner holds every permission. This profile is shown for reference.' : 'Only the workspace owner can change or remove an admin. Ask the owner to make changes here.'}</Notice></div>}
                <h3 className='ux-section'>Sign-in details</h3>
                <div className='ux-grid'>
                    <Field label='Employee Selection'>
                        <select name='email' disabled={!!person} value={details.email} onChange={onField}>
                            {person ? <option value={details.email}>{personName}</option> : (
                                <>
                                    <option value=''>Select Employee</option>
                                    <option value='admin'>Global Admin</option>
                                    {employees.filter((entry) => !currentProfiles.includes(entry.i_d) && !entry.dismissalDate).map((entry) => (
                                        <option key={entry.i_d} value={entry.i_d}>{entry.firstName} {entry.lastName} ({entry.i_d})</option>
                                    ))}
                                </>
                            )}
                        </select>
                    </Field>
                    <div className='ux-field'>
                        <label htmlFor='settings-password'>Access Password</label>
                        <div className='ux-with-button'>
                            {/* Without autoComplete='new-password' the browser fills in the admin's own
                                saved password, which then gets saved as this user's password. */}
                            <input
                                id='settings-password'
                                className='ux-input'
                                name='password'
                                type={showPass ? 'text' : 'password'}
                                autoComplete='new-password'
                                aria-describedby='settings-password-hint'
                                placeholder={person ? 'Leave blank to keep it' : ''}
                                value={details.password}
                                onChange={onField}
                            />
                            <Button iconOnly aria-label={showPass ? 'Hide password' : 'Show password'} onClick={() => setShowPass((shown) => !shown)}>{showPass ? <IoEyeOff /> : <IoEye />}</Button>
                        </div>
                        <span className='ux-note' id='settings-password-hint'>{PASSWORD_HINT}{person ? " Passwords can't be viewed. Type a new one above to replace it." : ''}</span>
                    </div>
                    <Field label='Access Level' hint={levelHint}>
                        <select name='accessLevel' value={details.accessLevel || 'user'} disabled={!!person && (isOwner || isSelf || !mayEdit)} onChange={onField}>
                            <option value='user'>User (only the permissions ticked below)</option>
                            <option value='admin'>Admin (starts with everything; the owner can narrow it)</option>
                        </select>
                    </Field>
                    <Field label='Opens On' hint='The page this user sees first after signing in. Only modules they are allowed to open are listed.'>
                        <select name='defaultModule' value={details.defaultModule || ''} onChange={onField}>
                            <option value=''>Automatic (as before)</option>
                            {landingChoices.map((page) => <option key={page.key} value={page.key}>{page.label}</option>)}
                            {details.defaultModule && !landingChoices.some((page) => page.key === details.defaultModule) && (
                                <option value={details.defaultModule}>{details.defaultModule} (no longer permitted, ignored)</option>
                            )}
                        </select>
                    </Field>
                </div>
                {person && isAdmin && (
                    <div className='settings-two-step'>
                        <span>Two-step sign-in: <strong>{twoStepOn ? 'on' : 'set up at next sign-in'}</strong></span>
                        {twoStepOn && !isSelf ? <Button small onClick={onResetTwoStep}>Reset for a new phone</Button> : null}
                    </div>
                )}
            </div>

            <div className='ux-block'>
                <h3 className='ux-section'>Access</h3>
                <Switch label='Login Access' name='enableLogin' checked={details.enableLogin} onChange={onField} />
                {staffDebtShown ? <Switch label='Debt Recovery' name='enableDebtRecovery' checked={details.enableDebtRecovery} onChange={onField} /> : null}
                {/* Epsilon needs a live connection to its provider, which the desktop
                    build never has, so the switch is left out there. */}
                {!desktop && (
                    <Switch
                        label={`Epsilon AI Access${seats.epsilonSeats > 0 ? ` (${seats.usedSeats} of ${seats.epsilonSeats} seats used)` : ''}`}
                        hint={seatHint}
                        name='aiAccess'
                        checked={details.aiAccess}
                        disabled={noSeats || seatsFull}
                        onChange={onField}
                    />
                )}
            </div>

            <div className='ux-block'>
                <div className='ux-block-head'>
                    <h3 className='ux-section'>Permissions</h3>
                    <SearchBox label='Search permissions' value={query} onChange={(event) => setQuery(event.target.value)} />
                </div>
                {becomingAdmin ? <p className='ux-note settings-group-note'>A new admin is saved holding every permission. Afterwards the workspace owner can untick what this admin should not reach. Approving where a module has an approval workflow still needs them added to it in Approval Rules.</p> : null}
                {targetAdmin && !ownerProfile && viewerIsOwner && details.accessLevel === 'admin' ? <p className='ux-note settings-group-note'>Untick what this admin should not reach, then save. They lose it at once, on every page and in Epsilon. Admin-only actions still need the module ticked.</p> : null}
                {needsWorkflow.map(([moduleKey, sections]) => (
                    <div className='ux-message' key={moduleKey}>
                        <Notice
                            tone='warn'
                            title={`${MODULE_NAMES[moduleKey] || moduleKey} has an approval workflow`}
                            action={onOpenApprovals ? <Button small onClick={() => onOpenApprovals(moduleKey, login)}>Add them in Approval Rules</Button> : null}
                        >
                            {`${everything ? `As an admin, ${login || 'this person'} can be chosen to approve ${sections.map((x) => SECTION_NAMES[x] || x).join(', ')}` : `The approval permission for ${sections.map((x) => SECTION_NAMES[x] || x).join(', ')} lets ${login || 'this person'} be chosen as an approver`}, but they approve only once they are on the ${MODULE_NAMES[moduleKey] || moduleKey} workflow, at a rank. ${!onOpenApprovals ? 'Ask someone who manages Approval Rules to add them.' : everything ? 'As an admin they hold every approval permission already, so add them there.' : 'Save this profile first, then add them there.'}`}
                        </Notice>
                    </div>
                ))}
                {query.trim() && !shownGroups.length && !showTwoStepGrant ? <Empty>No permission matches that search.</Empty> : null}
                {shownGroups.map((group) => (
                    <PermissionGroup
                        key={group.title}
                        title={group.title}
                        keys={group.shown}
                        total={group.keys}
                        held={held}
                        all={all}
                        locked={locked}
                        locations={locations}
                        onToggle={onPermission}
                        note={group.shown.includes('see_open_session_sales') ? 'see_open_session_sales shows the sales of sessions that are still open, in View Reports and Payment Receipts. Give it only to people who do not close sessions: anyone who does could copy the figures into their count.' : ''}
                    >
                        {group.keys.includes('allowBacklogs') && held.includes('allowBacklogs') && !all ? <BacklogHours person={person} details={details} backlogHours={backlogHours} onField={onField} /> : null}
                    </PermissionGroup>
                ))}
                {/* Only the owner hands this out, only to admins, and 'all'
                    does not include it (the server enforces all three). */}
                {showTwoStepGrant && (
                    <div className='settings-permission-group'>
                        <div className='ux-block-head'><h4 className='ux-section'>Security (owner only)</h4></div>
                        <Check value='manage_two_step' label={permissionLabel('manage_two_step')} note='manage_two_step' checked={held.includes('manage_two_step')} disabled={details.accessLevel !== 'admin'} onChange={onPermission} />
                        <p className='ux-note'>{details.accessLevel === 'admin' ? 'Lets this admin turn two-step sign-in on or off for others in Settings.' : 'Only for admins. Make this login an admin to give it.'}</p>
                    </div>
                )}
            </div>

            {person && <SignInDevices userId={person.emailid} />}
        </SlideOver>
    )
}
