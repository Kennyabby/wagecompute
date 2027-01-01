import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoChevronForward, IoCreateOutline, IoTrash } from 'react-icons/io5'
import { Button, Check, Dialog, Empty, Field, Notice, SectionHead, SlideOver, Switch, Tag } from '../Shared/ui/kit'
import { fitsIndustry } from '../Shared/industryFit'
import { layoutOfCompany, leadWith } from '../Shared/industryLayout'
import { useStaffDebt } from '../Shared/staffDebt'
import { APPROVAL_SECTIONS, MODULE_NAMES, SECTION_NAMES, hasWorkflow, sectionsHeld, sectionsOf } from '../../Resources/approvalWorkflow'
import { twoDp } from '../../Resources/twoDp'

// Modules whose approved postings the server can post on its own once the
// final approver approves (wageserver/UserModule/Approvals/autoPost.js), and
// what they are called in the switch's explanation. Transfer, production,
// damage, count and asset requests always post at the final approval, so
// the switch does not apply to them.
const AUTO_POST_MODULES = {
    expense: 'expenses',
    purchase: 'purchases (recorded awaiting receipt, as when posted by hand)',
    accommodation: 'accommodation payments',
    sales: 'sales days, debt recoveries, rentals and products added to a posted sales day',
    inventory: 'transfer requests made before transfer orders',
    attendance: 'monthly attendance',
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const lower = (value) => String(value || '').trim().toLowerCase()
// A profile's own name field holds the workspace's name, so a person's name
// comes from their employee record, matched on the ID they sign in with. The
// owner made at signup has no employee record.
const namesFrom = (employees) => {
    const byId = new Map((employees || []).map((employee) => [lower(employee.i_d), employee]))
    const nameOf = (profile) => {
        const employee = byId.get(lower(profile?.emailid))
        const full = employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : ''
        return full || (profile?.access === 'admin' ? 'Super Admin' : '')
    }
    const label = (profile) => {
        const name = nameOf(profile)
        const id = String(profile?.emailid || '')
        return name ? `${name} (ID: ${id})` : `ID: ${id}`
    }
    return { nameOf, label }
}
const titleOf = (moduleKey) => MODULE_NAMES[moduleKey] || moduleKey.charAt(0).toUpperCase() + moduleKey.slice(1)
const finalOf = (moduleConfig) => Math.max(1, Number(moduleConfig?.finalLevel) || 1)
// The saved default carries a placeholder key, 'emailid', which is nobody.
const realApprovers = (moduleConfig) => Object.entries(moduleConfig?.approverIds || {}).filter(([key]) => lower(key) && lower(key) !== 'emailid')
// Read the way the server reads it (callerRank): blank is rank 1, above the final is final.
const rankOf = (entry, final) => { const level = Number(entry?.rank); return level > 0 ? Math.min(level, final) : 1 }
const sectionWords = (moduleKey, sections) => (sections.includes('all') ? 'Every section' : sections.map((s) => SECTION_NAMES[s] || s).join(', '))

const NONE = []
// Recoveries are not asked for where staff are not charged for shortages. The
// section is hidden and stays saved for when staff debt is switched on again.
const RECOVERIES = ['postrecovery']

// Tick boxes for the sections an approver covers. Only sections the person
// holds the approval permission for can be ticked; the server refuses the
// rest. "Every section" is offered only to someone who holds them all.
const SectionPicks = ({ moduleKey, held, value, onChange, disabled, label, hidden = NONE }) => {
    const known = APPROVAL_SECTIONS[moduleKey] || []
    const every = value.includes('all')
    const holdsAll = known.length > 0 && known.every((s) => held.includes(s))
    const flip = (section) => (event) => {
        const base = every ? known : value
        const next = event.target.checked ? [...new Set([...base, section])] : base.filter((s) => s !== section)
        onChange(holdsAll && known.every((s) => next.includes(s)) ? ['all'] : next)
    }
    return (
        <div className='settings-section-picks' role='group' aria-label={label}>
            {known.length > 1 ? <Check label='Every section' checked={every} disabled={disabled || !holdsAll} onChange={(event) => onChange(event.target.checked ? ['all'] : [])} /> : null}
            {known.filter((section) => !hidden.includes(section)).map((section) => (
                <Check
                    key={section}
                    label={SECTION_NAMES[section] || section}
                    note={held.includes(section) ? '' : `Needs approve_${section} on Team Access`}
                    checked={every || value.includes(section)}
                    disabled={disabled || !held.includes(section)}
                    onChange={flip(section)}
                />
            ))}
        </div>
    )
}

/**
 * What a module's workflow looks like at a glance: one line per rank with
 * the people on it, then who else holds the permission. Used on the cards
 * and at the top of the panel.
 */
const summaryOf = (moduleKey, moduleConfig, profiles, byEmail, label, hidden = NONE) => {
    const final = finalOf(moduleConfig)
    const approvers = realApprovers(moduleConfig)
    const ranks = Array.from({ length: final }, (_, i) => i + 1).map((level) => ({
        level,
        people: approvers.filter(([, entry]) => rankOf(entry, final) === level).map(([id, entry]) => ({ id, entry, profile: byEmail.get(lower(id)) })),
    }))
    const listed = new Set(approvers.map(([id]) => lower(id)))
    const holders = profiles.filter((p) => p?.emailid && sectionsHeld(p, moduleKey).length && !listed.has(lower(p.emailid)))
    const known = APPROVAL_SECTIONS[moduleKey] || []
    // Sections nobody is listed for have no workflow: there the permission
    // alone approves (hasWorkflow on the server).
    const open = known.filter((section) => !hidden.includes(section) && !hasWorkflow(moduleConfig, section))
    const problems = []
    approvers.forEach(([id, entry]) => {
        const profile = byEmail.get(lower(id))
        if (!profile) { problems.push(`ID: ${id} has no sign-in on this workspace`); return }
        const held = sectionsHeld(profile, moduleKey)
        const saved = sectionsOf(entry)
        const missing = (saved.includes('all') ? known : saved).filter((s) => !held.includes(s))
        if (missing.length) problems.push(`${label(profile)} no longer holds ${missing.map((s) => `approve_${s}`).join(', ')}`)
    })
    const noFinal = approvers.length > 0 && !ranks[final - 1].people.length
    return { final, approvers, ranks, holders, open, problems, noFinal, known: known.filter((section) => !hidden.includes(section)) }
}

// Name first, ID under it, so a list of approvers reads down the names.
const Person = ({ id, name }) => (
    <span className='settings-wf-person'>
        <strong>{name || 'No name on file'}</strong>
        <small>ID: {id}</small>
    </span>
)
// The same, on one line, for the module cards.
const Chip = ({ id, name, note = '' }) => <span className='settings-wf-chip'>{name || 'No name on file'} <small>ID: {id}{note ? `, ${note}` : ''}</small></span>

// Modules that only some workspaces have. Their approvals are listed where
// the workspace has the module, or already saved rules for it.
const ONLY_WITH_MODULE = ['folios', 'price-lists', 'returns', 'front-office', 'forecourt', 'landed-cost', 'budgets', 'sites', 'grants', 'school']

const ApprovalRules = ({ config, canEdit, profiles = [], employees = [], focus = null, onSaveModule, onOpenTeam, enabledModules = null, centralCompany = null }) => {
    const { nameOf, label } = useMemo(() => namesFrom(employees), [employees])
    const [openKey, setOpenKey] = useState('')
    const { on: staffDebt } = useStaffDebt()
    const hidden = staffDebt ? NONE : RECOVERIES
    const [draft, setDraft] = useState(null) // the module being edited, a copy until saved
    const [adding, setAdding] = useState(null) // { who, rank, sections }
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const byEmail = useMemo(() => new Map((profiles || []).map((p) => [lower(p.emailid), p])), [profiles])
    // Every module that has approvals, including ones a workspace saved
    // before they existed (Assets, the newer Inventory sections).
    const modules = useMemo(() => {
        const saved = config.modules || {}
        const keys = [...new Set([...Object.keys(APPROVAL_SECTIONS), ...Object.keys(saved)])]
            .filter((key) => !ONLY_WITH_MODULE.includes(key) || saved[key] || !enabledModules || enabledModules.includes(key))
            .filter((key) => fitsIndustry(centralCompany, enabledModules).approval(key) || realApprovers(saved[key]).length > 0)
        // Approvals name three modules differently from the menu.
        const named = { accommodations: 'accommodation', expenses: 'expense', 'business-partners': 'customers' }
        const nav = (layoutOfCompany(centralCompany)?.nav || []).map((key) => named[key] || key)
        return leadWith(keys, nav).map((key) => [key, saved[key] || { type: 'rank', finalLevel: 1, approverIds: {} }])
    }, [config, enabledModules, centralCompany])
    const savedOf = (key) => (modules.find(([k]) => k === key) || [])[1]

    const startEdit = (key) => {
        const saved = savedOf(key) || {}
        setProblem('')
        setDraft({ type: 'rank', finalLevel: 1, ...saved, approverIds: { ...(saved.approverIds || {}) } })
    }

    // From Team Access: open the module's workflow, ready to add the person
    // whose permission led here.
    useEffect(() => {
        if (!focus?.module) return
        setOpenKey(focus.module)
        if (!canEdit) return
        startEdit(focus.module)
        const profile = focus.who ? byEmail.get(lower(focus.who)) : null
        const onIt = realApprovers(savedOf(focus.module)).some(([id]) => lower(id) === lower(focus.who))
        if (profile && !onIt) {
            const held = sectionsHeld(profile, focus.module)
            const known = APPROVAL_SECTIONS[focus.module] || []
            setAdding({ who: profile.emailid, rank: String(finalOf(savedOf(focus.module))), sections: held.length && held.length === known.length ? ['all'] : held })
        }
        // Only when a new request to focus arrives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focus?.at])

    const close = () => {
        if (saving) return
        setOpenKey('')
        setDraft(null)
        setAdding(null)
        setProblem('')
    }

    const setField = (field, value) => setDraft((was) => ({ ...was, [field]: value }))
    const setApprover = (id, field, value) => setDraft((was) => ({ ...was, approverIds: { ...was.approverIds, [id]: { ...(was.approverIds[id] || {}), [field]: value } } }))
    const removeApprover = (id) => setDraft((was) => { const next = { ...was.approverIds }; delete next[id]; return { ...was, approverIds: next } })

    const eligible = (moduleKey, approverIds) => (profiles || [])
        .filter((p) => p?.emailid && sectionsHeld(p, moduleKey).length)
        .filter((p) => !Object.keys(approverIds || {}).some((key) => lower(key) === lower(p.emailid)))
        .sort((a, b) => label(a).localeCompare(label(b)))

    const confirmAdd = () => {
        if (!adding?.who || !adding.sections.length) return
        setDraft((was) => ({ ...was, approverIds: { ...was.approverIds, [adding.who]: { rank: Number(adding.rank) || 1, sections: adding.sections } } }))
        setAdding(null)
    }

    const save = async () => {
        if (!draft || saving) return
        const final = Number(draft.finalLevel)
        if (!(final >= 1)) { setProblem('The final rank has to be 1 or more.'); return }
        const empty = realApprovers(draft).find(([, entry]) => !sectionsOf(entry).length)
        if (empty) { setProblem(`${byEmail.get(lower(empty[0])) ? label(byEmail.get(lower(empty[0]))) : `ID: ${empty[0]}`} covers no section. Tick at least one, or remove them.`); return }
        setSaving(true)
        setProblem('')
        const cleaned = {
            ...draft,
            finalLevel: final,
            approverIds: Object.fromEntries(Object.entries(draft.approverIds || {}).map(([id, entry]) => [id, lower(id) === 'emailid' ? entry : { ...entry, rank: Number(entry.rank) || 1 }])),
        }
        const failed = await onSaveModule(openKey, cleaned)
        setSaving(false)
        if (failed) setProblem(failed)
        else { setDraft(null); setAdding(null) }
    }

    const open = openKey ? (draft || savedOf(openKey)) : null
    const sum = open ? summaryOf(openKey, open, profiles || [], byEmail, label, hidden) : null
    const addingHeld = adding?.who ? sectionsHeld(byEmail.get(lower(adding.who)), openKey) : []

    return (
        <>
            <SectionHead
                sticky
                title='Approval Rules'
                description='Who approves each kind of posting, and at which rank. A request posts once someone at the final rank approves it. Where a module has no workflow, anyone holding its approval permission on Team Access approves alone. Open a module to see its workflow in full or change it.'
            />
            {!canEdit ? <div className='ux-message'><Notice tone='warn' title='You can look but not change'>Only admins, or users with configure_approvals, can change approval workflows.</Notice></div> : null}
            <div className='settings-wf-grid'>
                {modules.map(([moduleKey, moduleConfig]) => {
                    const s = summaryOf(moduleKey, moduleConfig, profiles || [], byEmail, label, hidden)
                    const auto = AUTO_POST_MODULES[moduleKey] ? (moduleConfig.autoPostOnFinalApproval === true ? 'Posts on final approval' : 'Posted by hand after approval') : 'Posts on final approval'
                    return (
                        <button key={moduleKey} type='button' className={`ux-card settings-wf-card${openKey === moduleKey ? ' is-open' : ''}`} onClick={() => { setDraft(null); setProblem(''); setOpenKey(moduleKey) }} aria-label={`Open the ${titleOf(moduleKey)} workflow`}>
                            <span className='settings-wf-head'>
                                <strong>{titleOf(moduleKey)}</strong>
                                {s.approvers.length ? <Tag tone='good'>{s.final === 1 ? 'One rank' : `${s.final} ranks`}</Tag> : <Tag>No workflow</Tag>}
                                <IoChevronForward className='settings-wf-go' aria-hidden='true' />
                            </span>
                            {s.approvers.length ? (
                                <span className='settings-wf-ladder'>
                                    {s.ranks.map((rank) => (
                                        <span key={rank.level} className='settings-wf-rank'>
                                            <span className='settings-wf-level'>{rank.level === s.final ? `Rank ${rank.level}, final` : `Rank ${rank.level}`}</span>
                                            <span className={rank.people.length ? 'settings-wf-chips' : 'ux-muted'}>{rank.people.length ? rank.people.map((p) => <Chip key={p.id} id={p.id} name={p.profile ? nameOf(p.profile) : ''} />) : 'Nobody'}</span>
                                        </span>
                                    ))}
                                </span>
                            ) : (
                                <span className='settings-wf-none'>
                                    {s.holders.length ? `${plural(s.holders.length, 'person')} with the permission approve alone: ${s.holders.slice(0, 3).map(label).join(', ')}${s.holders.length > 3 ? ` and ${s.holders.length - 3} more` : ''}.` : 'Nobody holds an approval permission for this module yet.'}
                                </span>
                            )}
                            <span className='settings-wf-foot ux-muted'>
                                {s.approvers.length && s.holders.length ? `${plural(s.holders.length, 'other person')} with the permission, not on it. ` : ''}
                                {s.approvers.length && s.open.length ? `${s.open.length} of ${s.known.length} sections have no workflow. ` : ''}
                                {auto}.
                            </span>
                            {s.noFinal ? <Tag tone='warn'>Nobody at the final rank</Tag> : s.problems.length ? <Tag tone='warn'>{plural(s.problems.length, 'approver')} to check</Tag> : null}
                        </button>
                    )
                })}
            </div>

            {open ? (
                <SlideOver
                    wide
                    title={`${titleOf(openKey)} approvals`}
                    subtitle={draft ? 'Changing the workflow. Nothing is saved until you save it.' : (sum.approvers.length ? `${plural(sum.approvers.length, 'approver')}, final rank ${sum.final}` : 'No workflow yet')}
                    onClose={close}
                    footer={draft ? (
                        <>
                            <Button disabled={saving} onClick={() => { setDraft(null); setAdding(null); setProblem('') }}>Cancel changes</Button>
                            <Button className='ux-push' disabled={saving} onClick={() => setAdding({ who: '', rank: String(Number(draft.finalLevel) || 1), sections: [] })}><IoAdd /> Add an approver</Button>
                            <Button variant='primary' disabled={saving} onClick={save}>{saving ? 'Saving...' : 'Save this workflow'}</Button>
                        </>
                    ) : (
                        <>
                            <Button onClick={close}>Close</Button>
                            {canEdit ? <Button variant='primary' className='ux-push' onClick={() => startEdit(openKey)}><IoCreateOutline /> Edit workflow</Button> : null}
                        </>
                    )}
                >
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
                    {sum.noFinal ? <div className='ux-message'><Notice tone='warn' title={`Nobody is at rank ${sum.final}, the final rank`} action={!draft && canEdit ? <Button small onClick={() => startEdit(openKey)}>Edit workflow</Button> : null}>Requests here can be approved but never posted. Put someone at rank {sum.final}, or lower the final rank to the highest rank in use.</Notice></div> : null}
                    {sum.problems.map((text) => <div className='ux-message' key={text}><Notice tone='warn' title='An approver to check' action={onOpenTeam ? <Button small onClick={() => { close(); onOpenTeam() }}>Open Team Access</Button> : null}>{text}. They cannot approve here until that is fixed on Team Access, or they are removed from this workflow.</Notice></div>)}

                    {draft ? (
                        <div className='ux-block'>
                            <h3 className='ux-section'>How it works</h3>
                            <div className='ux-grid settings-narrow'>
                                <Field label='Final rank' hint='The rank whose approval posts a request. Lower ranks approve first, in order.'>
                                    <input type='number' min='1' value={draft.finalLevel ?? 1} onChange={(event) => setField('finalLevel', event.target.value)} />
                                </Field>
                            </div>
                            {AUTO_POST_MODULES[openKey] ? (
                                <Switch
                                    label='Post automatically after final approval'
                                    hint={`On: ${staffDebt ? AUTO_POST_MODULES[openKey] : AUTO_POST_MODULES[openKey].replace('debt recoveries, ', '')} are posted the moment the final approver approves them, recorded as the requester's own post. If posting fails (for example, not enough funds on the payment method), it stays approved with the reason and can be posted by hand. Off: once approved, the requester, an admin or someone with the posting permission posts it.`}
                                    aria-label={`Post ${titleOf(openKey)} automatically after final approval`}
                                    checked={draft.autoPostOnFinalApproval === true}
                                    onChange={(event) => setField('autoPostOnFinalApproval', event.target.checked)}
                                />
                            ) : null}
                        </div>
                    ) : (
                        <dl className='ux-facts'>
                            <div><dt>Final rank</dt><dd>{sum.final}</dd></div>
                            <div><dt>After final approval</dt><dd>{AUTO_POST_MODULES[openKey] ? (open.autoPostOnFinalApproval === true ? 'Posted at once' : 'Posted by hand') : 'Posted at once'}</dd></div>
                            <div><dt>Sections</dt><dd>{sum.known.map((s) => SECTION_NAMES[s] || s).join(', ') || 'None'}</dd></div>
                        </dl>
                    )}

                    <h3 className='ux-section settings-wf-gap'>Approvers</h3>
                    {realApprovers(open).length ? (
                        <div className='ux-card'>
                            <table className='ux-table settings-approvers'>
                                <thead><tr><th>Approver</th><th>Rank</th><th>Sections</th>{draft ? <th aria-label='Remove' /> : null}</tr></thead>
                                <tbody>
                                    {realApprovers(open)
                                        .sort((a, b) => rankOf(a[1], sum.final) - rankOf(b[1], sum.final))
                                        .map(([id, entry]) => {
                                            const profile = byEmail.get(lower(id))
                                            const held = sectionsHeld(profile, openKey)
                                            const saved = sectionsOf(entry)
                                            const level = rankOf(entry, sum.final)
                                            return (
                                                <tr key={id}>
                                                    <td data-label='Approver'><Person id={id} name={profile ? nameOf(profile) : ''} />{!profile ? <Tag tone='warn'>No sign-in with this ID</Tag> : null}</td>
                                                    <td data-label='Rank'>
                                                        {draft
                                                            ? <input className='ux-input settings-wf-rank-input' type='number' min='1' aria-label={`Rank of ${profile ? label(profile) : id}`} value={entry.rank ?? 1} onChange={(event) => setApprover(id, 'rank', event.target.value)} />
                                                            : <Tag tone={level === sum.final ? 'good' : ''}>{level === sum.final ? `${level}, final` : level}</Tag>}
                                                    </td>
                                                    <td data-label='Sections'>
                                                        {draft
                                                            ? <SectionPicks moduleKey={openKey} held={[...new Set([...held, ...(saved.includes('all') ? [] : saved)])]} value={saved} label={`Sections for ${profile ? label(profile) : id}`} onChange={(value) => setApprover(id, 'sections', value)} hidden={hidden} />
                                                            : sectionWords(openKey, saved)}
                                                    </td>
                                                    {draft ? <td className='is-end'><Button variant='quiet' small iconOnly aria-label={`Remove ${profile ? label(profile) : id}`} title='Remove from this workflow' onClick={() => removeApprover(id)}><IoTrash /></Button></td> : null}
                                                </tr>
                                            )
                                        })}
                                </tbody>
                            </table>
                        </div>
                    ) : <Empty title='No workflow yet'>{draft ? 'Add an approver to start one.' : 'Anyone holding an approval permission for this module approves alone, at the final rank.'}{!draft && canEdit ? <><br /><Button small onClick={() => startEdit(openKey)}>Edit workflow</Button></> : null}</Empty>}

                    <h3 className='ux-section settings-wf-gap'>Who approves each section</h3>
                    <div className='ux-card'>
                        <table className='ux-table'>
                            <thead><tr><th>Section</th><th>Approved by</th></tr></thead>
                            <tbody>{sum.known.map((section) => {
                                const onIt = realApprovers(open).filter(([, entry]) => sectionsOf(entry).includes('all') || sectionsOf(entry).includes(section))
                                const holders = (profiles || []).filter((p) => p?.emailid && sectionsHeld(p, openKey).includes(section))
                                return (
                                    <tr key={section}>
                                        <td>{SECTION_NAMES[section] || section}</td>
                                        <td>{onIt.length
                                            ? <span className='settings-wf-chips'>{onIt.sort((a, b) => rankOf(a[1], sum.final) - rankOf(b[1], sum.final)).map(([id, entry]) => <Chip key={id} id={id} name={byEmail.get(lower(id)) ? nameOf(byEmail.get(lower(id))) : ''} note={`rank ${rankOf(entry, sum.final)}`} />)}</span>
                                            : holders.length ? <>No workflow. Anyone with approve_{section} approves alone: <span className='settings-wf-chips'>{holders.map((p) => <Chip key={p.emailid} id={p.emailid} name={nameOf(p)} />)}</span></> : <span className='ux-muted'>Nobody yet. Give approve_{section} on Team Access.</span>}</td>
                                    </tr>
                                )
                            })}</tbody>
                        </table>
                    </div>

                    {sum.holders.length && realApprovers(open).length ? (
                        <>
                            <h3 className='ux-section settings-wf-gap'>Hold the permission but are not on it</h3>
                            <p className='ux-note'>They approve only sections with no workflow. {draft ? 'Use Add an approver to put them on it.' : ''}</p>
                            <ul className='settings-wf-list'>{sum.holders.map((p) => <li key={p.emailid}><Person id={p.emailid} name={nameOf(p)} /><small className='ux-muted'> {sectionWords(openKey, sectionsHeld(p, openKey))}</small></li>)}</ul>
                        </>
                    ) : null}
                </SlideOver>
            ) : null}

            {adding && draft ? (
                <Dialog
                    title={`Add an approver to ${titleOf(openKey)}`}
                    onClose={() => setAdding(null)}
                    onSubmit={confirmAdd}
                    footer={<><Button onClick={() => setAdding(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!adding.who || !adding.sections.length}>Add to the workflow</Button></>}
                >
                    {(() => {
                        const choices = eligible(openKey, draft.approverIds)
                        if (!choices.length) {
                            return (
                                <Notice tone='warn' title='Nobody can be chosen yet' action={onOpenTeam ? <Button small onClick={() => { setAdding(null); close(); onOpenTeam() }}>Open Team Access</Button> : null}>
                                    Only admins and people who hold an approval permission for {titleOf(openKey)} can approve it, and everyone who does is on it already. Tick the permission on a profile in Team Access, save, then come back here.
                                </Notice>
                            )
                        }
                        return (
                            <>
                                <Field label='Approver' hint='Admins, and people who hold at least one approval permission for this module and are not on it yet.'>
                                    <select autoFocus value={adding.who} onChange={(event) => {
                                        const who = event.target.value
                                        const held = sectionsHeld(byEmail.get(lower(who)), openKey)
                                        const known = APPROVAL_SECTIONS[openKey] || []
                                        setAdding((prev) => ({ ...prev, who, sections: held.length && held.length === known.length ? ['all'] : held }))
                                    }}>
                                        <option value=''>Choose a person</option>
                                        {choices.map((p) => <option key={p.emailid} value={p.emailid}>{label(p)}</option>)}
                                    </select>
                                </Field>
                                <Field label='Rank' hint={`1 approves first. Rank ${Math.max(1, Number(draft.finalLevel) || 1)} is the final rank, whose approval posts a request.`}>
                                    <input type='number' min='1' value={twoDp(adding.rank)} onChange={(event) => setAdding((prev) => ({ ...prev, rank: event.target.value }))} />
                                </Field>
                                {adding.who ? (
                                    <Field label='Sections'>
                                        <SectionPicks moduleKey={openKey} held={addingHeld} value={adding.sections} label='Sections' hidden={hidden} onChange={(sections) => setAdding((prev) => ({ ...prev, sections }))} />
                                    </Field>
                                ) : null}
                            </>
                        )
                    })()}
                </Dialog>
            ) : null}
        </>
    )
}

export default ApprovalRules
