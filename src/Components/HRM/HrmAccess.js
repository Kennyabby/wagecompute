import { Fragment, useEffect, useMemo, useState } from 'react'
import { IoAdd, IoCloudUploadOutline, IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Stat, Switch, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { downloadTemplate, readListFile } from '../Shared/lists/listSheets'
import { askedView, countOf, hasRole, holds, showDay } from './hrmShared'

// Who holds what in HRM (plan section 4, appendix P, S and A). Each part
// shows only for those the server lets in; the server checks again.

const KeyPicker = ({ keys, value, onChange, limitTo }) => {
    const groups = useMemo(() => {
        const out = new Map()
        keys.forEach((key) => { if (!out.has(key.group)) out.set(key.group, []); out.get(key.group).push(key) })
        return [...out.entries()]
    }, [keys])
    return (
        <div className='hrm-keys'>
            {groups.map(([group, list]) => (
                <fieldset key={group} className='hrm-key-group'>
                    <legend>{group}</legend>
                    {list.map((key) => (
                        <Check
                            key={key.key}
                            label={key.label}
                            note={limitTo && !limitTo.includes(key.key) ? 'You do not hold this, so you cannot give it' : undefined}
                            disabled={limitTo && !limitTo.includes(key.key)}
                            checked={value.includes(key.key)}
                            onChange={(event) => onChange(event.target.checked ? [...value, key.key] : value.filter((one) => one !== key.key))}
                        />
                    ))}
                </fieldset>
            ))}
        </div>
    )
}

const IMPORT_WORDS = { sheet: 'Sign-ins', one: 'row', many: 'rows' }
const DONE_TEXT = { made: 'Sign-in made', changed: 'Access changed', same: 'Already held this' }

/**
 * Sign-ins from a spreadsheet. The template's notes list this workspace's
 * templates and locations; the server checks every row with the same rules as
 * the Change button, so the file cannot give more than the person importing holds.
 */
const LoginsImport = ({ ask, say, templates, locations, onDone, onClose }) => {
    const [rows, setRows] = useState(null)
    const [results, setResults] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const columns = [
        { name: 'staffNumber', heading: 'Staff number', note: 'As on the employee record. Someone without a sign-in gets one, and their setup link by email.' },
        { name: 'templates', heading: 'Templates', note: `Separate two with a comma. ${templates.length ? `Templates here: ${templates.filter((item) => !item.archived).map((item) => item.name).join(', ')}.` : 'Employee gives self-service only.'}` },
        { name: 'locations', heading: 'Locations', note: `Needed for Department manager and Store manager. ${locations.size ? `Locations here: ${[...locations.values()].join(', ')}.` : ''}` },
    ]
    const choose = async (picked) => {
        if (!picked) return
        setProblem('')
        setResults(null)
        try { setRows((await readListFile(picked, { columns, maxRows: 100 }, IMPORT_WORDS)).rows) } catch (error) { setProblem(error.message || 'The file could not be opened.') }
    }
    const send = async () => {
        setBusy(true)
        const resp = await ask('hrm/logins/import', { rows })
        setBusy(false)
        if (resp.err || !resp.results) { setProblem(resp.mess || 'The file could not be imported.'); return }
        setResults(resp.results)
        const done = resp.results.filter((row) => row.ok).length
        if (done) say(`${countOf(done, 'row', 'rows')} done.`)
    }
    return (
        <Dialog wide title='Import sign-ins' onClose={() => { if (!busy) (results ? onDone : onClose)() }} onSubmit={results ? onDone : send}
            footer={results ? <Button variant='primary' type='submit'>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !rows?.length}>{busy ? 'Importing' : `Import ${countOf(rows?.length || 0, 'row', 'rows')}`}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            <p className='ux-note'>One row per person, up to 100 at a time. Someone who already has a sign-in gets the templates and locations in the file in place of what they hold now; permissions given one by one stay. Only an HR super admin can make another HR super admin.</p>
            <div className='ux-grid'>
                <Field label='File' wide hint='Fill in the template, then choose it here.'>
                    <input type='file' accept='.xlsx,.csv' disabled={busy || !!results} onChange={(event) => choose(event.target.files?.[0])} />
                </Field>
            </div>
            <Button small onClick={() => downloadTemplate({ columns, maxRows: 100 }, IMPORT_WORDS)}><IoDownloadOutline aria-hidden='true' /> Download the template</Button>
            {results ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Row</th><th>Employee</th><th>Result</th></tr></thead>
                        <tbody>{results.map((row) => (
                            <tr key={row.row}>
                                <td>{row.row}</td>
                                <td>{row.name ? `${row.name} (${row.id})` : row.id || '-'}</td>
                                <td className='is-stack'>
                                    {!row.ok ? <Tag tone='bad'>{row.problem}</Tag> : <Tag tone='good'>{DONE_TEXT[row.done] || 'Done'}</Tag>}
                                    {row.ok && row.done === 'made' ? <span className='ux-note'>{row.emailed ? `The link went to ${row.to}.` : row.emailProblem}</span> : null}
                                </td>
                            </tr>
                        ))}</tbody>
                    </table>
                </TableRoom>
            ) : null}
        </Dialog>
    )
}

const Grants = ({ me, ask, say, keys, templates, locations }) => {
    const [rows, setRows] = useState(null)
    const [problem, setProblem] = useState('')
    const [query, setQuery] = useKept('grantQuery', '')
    const [editing, setEditing] = useState(null)
    const [exporting, setExporting] = useState(false)
    const [importing, setImporting] = useState(false)
    const refresh = async () => {
        const resp = await ask('hrm/grants/list', {})
        if (resp.err) { setProblem(resp.mess || 'The list could not be loaded.'); return }
        setRows(resp.logins)
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const names = useMemo(() => new Map(templates.map((template) => [template.key, template.name])), [templates])
    const shown = (rows || []).filter((row) => !query.trim() || `${row.emailid} ${row.name}`.toLowerCase().includes(query.trim().toLowerCase()))
    const save = async () => {
        const resp = await ask('hrm/grants/set', { emailid: editing.emailid, templates: editing.templates, keys: editing.keys, locations: editing.locations })
        if (resp.err) { setEditing({ ...editing, problem: resp.mess || 'It could not be saved.' }); return }
        setEditing(null)
        say(`HRM access saved for ${resp.emailid}.`)
        refresh()
    }
    const scoped = (editing?.templates || []).some((key) => ['department_manager', 'store_manager'].includes(key))
    return (
        <>
            <div className='ux-toolbar'>
                <SearchBox label='Search by sign-in or name' value={query} onChange={(event) => setQuery(event.target.value)} />
                <span className='ux-count' role='status'>{countOf(shown.length, 'sign-in', 'sign-ins')}</span>
                <Button small onClick={() => setImporting(true)}><IoCloudUploadOutline aria-hidden='true' /> Import</Button>
                {rows?.length ? <Button small onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
            </div>
            {importing ? <LoginsImport ask={ask} say={say} templates={templates} locations={locations} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh() }} /> : null}
            {/* Turning a sign-in off lives in one place, Team Access, because that
                switch also ends the person's open sessions straight away. */}
            <p className='hrm-note'>Staff get a sign-in from the Employees tab: tick them and press Give sign-ins, or open one person and press Give a sign-in. To turn a sign-in off, or to reset its password, use Settings, Team Access, so their open sessions end at once.</p>
            <Card flush>
                {problem ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : !rows ? <Loading label='Loading the sign-ins' rows={5} /> : !shown.length ? <Empty title='Nothing matches' /> : (
                    <Paged rows={shown} label='sign-ins' keepAs='grants' resetKey={query}>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Sign-in</th><th>Templates</th><th>Extra permissions</th><th>Locations</th><th>Changed</th><th aria-label='Change' /></tr></thead>
                                <tbody>
                                    {page.map((row) => (
                                        <tr key={row.emailid}>
                                            <td>{row.emailid}{row.name ? <div className='ux-note'>{row.name}</div> : null}</td>
                                            <td>{row.holdsEverything ? <Tag tone='good'>{row.owner ? 'Owner: everything' : 'Workspace admin: everything'}</Tag> : row.templates.length ? row.templates.map((key) => names.get(key) || key).join(', ') : <span className='ux-muted'>None</span>}</td>
                                            <td>{row.keys.length ? countOf(row.keys.length, 'permission', 'permissions') : '-'}</td>
                                            <td>{row.locations.length ? row.locations.map((id) => locations.get(id) || id).join(', ') : '-'}</td>
                                            <td className='ux-date'>{row.updatedAt ? `${showDay(row.updatedAt)} by ${row.updatedBy}` : '-'}</td>
                                            <td className='is-end'>{!row.holdsEverything && row.emailid !== me.emailid ? <Button small onClick={() => setEditing({ ...row })}>Change</Button> : null}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
            {exporting ? (
                <SheetExport title='Export who holds what' file='hrm access' onClose={() => setExporting(false)} choices={[
                    { key: 'all', label: 'Every sign-in shown', note: 'One row per sign-in with its templates, permissions and locations.', sheet: 'Access', make: async () => ({
                        columns: ['Sign-in', 'Name', 'Templates', 'Extra permissions', 'Locations', 'Changed on', 'Changed by'].map((heading, index) => ({ name: `c${index}`, heading })),
                        rows: shown.map((row) => ({
                            c0: row.emailid, c1: row.name || '',
                            c2: row.holdsEverything ? 'Everything' : row.templates.map((key) => names.get(key) || key).join(', '),
                            c3: row.keys.join(', '), c4: row.locations.map((id) => locations.get(id) || id).join(', '),
                            c5: row.updatedAt ? showDay(row.updatedAt) : '', c6: row.updatedBy || '',
                        })),
                    }) },
                ]} />
            ) : null}
            {editing ? (
                <Dialog
                    wide
                    title={`HRM access for ${editing.emailid}`}
                    onClose={() => setEditing(null)}
                    onSubmit={save}
                    footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant='primary' type='submit'>Save access</Button></>}
                >
                    {editing.problem ? <Notice tone='warn'>{editing.problem}</Notice> : null}
                    <h3 className='ux-section'>Templates</h3>
                    <div className='hrm-keys'>
                        {templates.filter((template) => !template.archived).map((template) => (
                            <Check
                                key={template.key}
                                label={template.name}
                                note={template.note}
                                disabled={template.key === 'super_admin' && !me.superAdmin}
                                checked={editing.templates.includes(template.key)}
                                onChange={(event) => setEditing({ ...editing, templates: event.target.checked ? [...editing.templates, template.key] : editing.templates.filter((key) => key !== template.key) })}
                            />
                        ))}
                    </div>
                    {scoped ? (
                        <>
                            <h3 className='ux-section'>Locations they manage</h3>
                            <p className='ux-note'>Department and store managers see and act only for staff at these locations.</p>
                            <div className='hrm-keys'>
                                {[...locations.entries()].map(([id, name]) => (
                                    <Check key={id} label={name} checked={editing.locations.includes(id)} onChange={(event) => setEditing({ ...editing, locations: event.target.checked ? [...editing.locations, id] : editing.locations.filter((one) => one !== id) })} />
                                ))}
                            </div>
                        </>
                    ) : null}
                    <h3 className='ux-section'>Extra permissions</h3>
                    <p className='ux-note'>On top of the templates. You can only give what you hold yourself.</p>
                    <KeyPicker keys={keys} value={editing.keys} onChange={(next) => setEditing({ ...editing, keys: next })} limitTo={me.superAdmin ? null : me.keys} />
                </Dialog>
            ) : null}
        </>
    )
}

const sameKeys = (a, b) => a.length === b.length && a.every((key) => b.includes(key))

/**
 * Every permission against every template, on one screen. Ticks are kept
 * here until Save, which sends all changed templates together; the server
 * checks them all before writing any. Only an HR super admin can change
 * them. HR admins see the matrix to read.
 */
const PermissionMatrix = ({ me, ask, say, keys, templates, onChanged }) => {
    const live = templates.filter((template) => !template.archived)
    const [draft, setDraft] = useState({})
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const editable = !!me.superAdmin
    const groups = useMemo(() => {
        const out = new Map()
        keys.forEach((key) => { if (!out.has(key.group)) out.set(key.group, []); out.get(key.group).push(key) })
        return [...out.entries()]
    }, [keys])
    const heldBy = (template) => draft[template.key] ?? template.keys
    const changed = live.filter((template) => template.key !== 'super_admin' && draft[template.key] && !sameKeys(draft[template.key], template.keys))
    const toggle = (template, key, on) => setDraft((now) => {
        const current = now[template.key] ?? template.keys
        return { ...now, [template.key]: on ? [...current.filter((one) => one !== key), key] : current.filter((one) => one !== key) }
    })
    // A whole row on or off for every template that can change.
    const toggleRow = (key, on) => live.filter((template) => template.key !== 'super_admin').forEach((template) => toggle(template, key, on))
    const save = async () => {
        if (busy || !changed.length) return
        setBusy(true)
        setProblem('')
        const resp = await ask('hrm/templates/matrix', { changes: Object.fromEntries(changed.map((template) => [template.key, draft[template.key]])) })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The changes could not be saved.'); return }
        setDraft({})
        say(`Permissions saved on ${countOf(resp.saved, 'template', 'templates')}.`)
        onChanged()
    }
    return (
        <Card
            title='Permission matrix'
            description={editable
                ? 'Tick what each template may do, then save. Changes are kept on this page until you save them, and people holding a template get the new permissions at once.'
                : 'What each template may do. Only an HR super admin can change it.'}
            actions={editable && changed.length ? (
                <>
                    <Button small disabled={busy} onClick={() => { setDraft({}); setProblem('') }}>Undo changes</Button>
                    <Button small variant='primary' disabled={busy} onClick={save}>{busy ? 'Saving...' : `Save changes (${countOf(changed.length, 'template', 'templates')})`}</Button>
                </>
            ) : null}
            flush
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Nothing was saved'><span role='alert'>{problem}</span></Notice></div> : null}
            <TableRoom>
                <table className='ux-table hrm-matrix'>
                    <thead>
                        <tr>
                            <th>Permission</th>
                            {live.map((template) => <th key={template.key} className='hrm-matrix-col' scope='col'>{template.name}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map(([group, list]) => (
                            <Fragment key={group}>
                                <tr className='hrm-matrix-group'><td colSpan={live.length + 1}>{group}</td></tr>
                                {list.map((key) => {
                                    const changeable = live.filter((template) => template.key !== 'super_admin')
                                    const everyone = changeable.length > 0 && changeable.every((template) => heldBy(template).includes(key.key))
                                    return (
                                        <tr key={key.key}>
                                            <td className='hrm-matrix-key'>
                                                {key.label}
                                                {editable && changeable.length ? (
                                                    <button type='button' className='hrm-matrix-row' disabled={busy} onClick={() => toggleRow(key.key, !everyone)}>
                                                        {everyone ? 'Untick for all' : 'Tick for all'}
                                                    </button>
                                                ) : null}
                                            </td>
                                            {live.map((template) => {
                                                const all = template.key === 'super_admin'
                                                const on = all || heldBy(template).includes(key.key)
                                                const moved = !all && !!draft[template.key] && on !== template.keys.includes(key.key)
                                                return (
                                                    <td key={template.key} className={moved ? 'hrm-matrix-cell is-changed' : 'hrm-matrix-cell'} data-label={template.name}>
                                                        <input
                                                            type='checkbox'
                                                            aria-label={`${template.name}: ${key.label}`}
                                                            title={all ? 'The HR super admin always holds every permission' : undefined}
                                                            checked={on}
                                                            disabled={all || !editable || busy}
                                                            onChange={(event) => toggle(template, key.key, event.target.checked)}
                                                        />
                                                    </td>
                                                )
                                            })}
                                        </tr>
                                    )
                                })}
                            </Fragment>
                        ))}
                    </tbody>
                </table>
            </TableRoom>
        </Card>
    )
}

const Templates = ({ me, ask, say, keys, templates, onChanged }) => {
    const [editing, setEditing] = useState(null)
    const save = async () => {
        const resp = await ask('hrm/templates/save', { key: editing.key, name: editing.name, keys: editing.keys })
        if (resp.err) { setEditing({ ...editing, problem: resp.mess || 'It could not be saved.' }); return }
        setEditing(null)
        say('Template saved.')
        onChanged()
    }
    const archive = async (template) => {
        const resp = await ask('hrm/templates/archive', { key: template.key, archived: !template.archived })
        if (resp.err) { say(resp.mess || 'It could not be changed.', 'error'); return }
        say(template.archived ? 'Template brought back.' : 'Template archived.')
        onChanged()
    }
    const defaults = async () => {
        const resp = await ask('hrm/templates/defaults', {})
        if (resp.err) { say(resp.mess || 'It could not be done.', 'error'); return }
        say(resp.added?.length ? `Default permissions put back on ${countOf(resp.added.length, 'template', 'templates')}.` : 'Every template already had its default permissions.')
        onChanged()
    }
    return (
        <>
        <Card
            title='Templates'
            description='A template is a set of permissions given together. The HR super admin template always holds everything.'
            actions={me.superAdmin ? <><Button small onClick={defaults}>Put default permissions back</Button><Button small onClick={() => setEditing({ key: '', name: '', keys: [] })}><IoAdd /> Add a template</Button></> : null}
            flush
        >
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Template</th><th>Permissions</th><th>State</th><th aria-label='Actions' /></tr></thead>
                    <tbody>
                        {templates.map((template) => (
                            <tr key={template.key}>
                                <td>{template.name}{template.note ? <div className='ux-note'>{template.note}</div> : null}</td>
                                <td>{template.key === 'super_admin' ? 'Every permission' : countOf(template.keys.length, 'permission', 'permissions')}</td>
                                <td>{template.archived ? <Tag>Archived</Tag> : template.builtIn ? <Tag>Built in</Tag> : <Tag tone='good'>Your own</Tag>}</td>
                                <td className='is-end'>
                                    {me.superAdmin && template.key !== 'super_admin' ? <Button small onClick={() => setEditing({ ...template })}>Change</Button> : null}
                                    {me.superAdmin && !template.builtIn ? <Button small variant='quiet' onClick={() => archive(template)}>{template.archived ? 'Bring back' : 'Archive'}</Button> : null}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </TableRoom>
            {editing ? (
                <Dialog
                    wide
                    title={editing.key ? `Change ${editing.name}` : 'Add a template'}
                    onClose={() => setEditing(null)}
                    onSubmit={save}
                    footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!editing.name.trim()}>Save the template</Button></>}
                >
                    {editing.problem ? <Notice tone='warn'>{editing.problem}</Notice> : null}
                    <Field label='Name'><input maxLength={60} value={editing.name} disabled={!!editing.builtIn} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></Field>
                    <KeyPicker keys={keys} value={editing.keys} onChange={(next) => setEditing({ ...editing, keys: next })} />
                </Dialog>
            ) : null}
        </Card>
        <PermissionMatrix me={me} ask={ask} say={say} keys={keys} templates={templates} onChanged={onChanged} />
        </>
    )
}

const Network = ({ me, ask, say }) => {
    const [state, setState] = useState(null)
    const [text, setText] = useState('')
    const [problem, setProblem] = useState('')
    const refresh = async () => {
        const resp = await ask('hrm/network/get', {})
        if (resp.err) { setProblem(resp.mess || 'It could not be loaded.'); return }
        setState(resp)
        setText((resp.networks || []).join('\n'))
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async (on) => {
        const resp = await ask('hrm/network/set', { on, networks: text.split(/[\s,]+/).filter(Boolean) })
        if (resp.err) { setProblem(resp.mess || 'It could not be saved.'); return }
        setProblem('')
        setState(resp)
        say(on ? 'HRM now opens only from these networks.' : 'HRM opens from any network.')
    }
    if (!state) return <Card>{problem ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : <Loading label='Loading the network list' rows={3} />}</Card>
    return (
        <Card title='Workplace networks' description='When this is on, HRM opens only from the addresses listed. The workspace owner can always change it, from anywhere.'>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            <Switch label='Only from these networks' hint={state.on ? 'On' : 'Off'} checked={!!state.on} onChange={(event) => save(event.target.checked)} />
            <Field wide label='Addresses and ranges' hint={`One per line, like 102.89.4.0/24 or 41.58.1.7. You are on ${state.yourAddress}, which is ${state.yoursIncluded ? '' : 'not '}on the list.`}>
                <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} />
            </Field>
            <Button variant='primary' onClick={() => save(state.on)}>Save the list</Button>
            {!me.owner && state.on && !state.yoursIncluded ? <Notice tone='warn'>Saving a list without your own address would shut you out.</Notice> : null}
        </Card>
    )
}

/** Who has an authenticator set up, and removing one for a lost or replaced phone. */
const TwoStepPeople = ({ ask, say }) => {
    const [people, setPeople] = useState(null)
    const [problem, setProblem] = useState('')
    const [query, setQuery] = useKept('twoStepQuery', '')
    const [removing, setRemoving] = useState(null)
    const refresh = async () => {
        const resp = await ask('hrm/twoStep/people', {})
        if (resp.err || !resp.people) { setProblem(resp.mess || 'The list could not be loaded.'); return }
        setProblem('')
        setPeople(resp.people)
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return (people || []).filter((row) => !words || [row.emailid, row.name, row.device?.name].some((value) => String(value || '').toLowerCase().includes(words)))
    }, [people, query])
    const remove = async () => {
        const resp = await ask('hrm/twoStep/remove', { emailid: removing.emailid, actorPassword: removing.password })
        if (resp.err) { setRemoving({ ...removing, problem: resp.mess || 'It could not be removed.' }); return }
        setRemoving(null)
        say('Device removed. They set up a new one at their next sign-in, and their open sessions have ended.')
        refresh()
    }
    const enrolled = (people || []).filter((row) => row.enrolled).length
    return (
        <Card title='Who has it set up' description='Remove a device when a phone is lost or replaced. The person sets up a new authenticator at their next sign-in.'>
            {problem && !people ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : !people ? <Loading label='Loading the sign-ins' rows={4} /> : (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label='Search by sign-in, name or device' value={query} onChange={(event) => setQuery(event.target.value)} />
                        <span className='ux-count' role='status'>{enrolled} of {countOf(people.length, 'sign-in', 'sign-ins')} set up</span>
                    </div>
                    {!shown.length ? <Empty title='Nothing matches' /> : (
                        <Paged rows={shown} label='sign-ins' keepAs='two-step people' resetKey={query}>{(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Sign-in</th><th>Two-step</th><th>Device</th><th>Set up on</th><th>Last code</th><th aria-label='Remove' /></tr></thead>
                                    <tbody>{page.map((row) => (
                                        <tr key={row.emailid}>
                                            <td>{row.emailid}{row.name ? <div className='ux-note'>{row.name}</div> : null}</td>
                                            <td>{row.enrolled ? <Tag tone='good'>Set up</Tag> : <Tag>Not set up</Tag>}</td>
                                            <td>{row.device ? [row.device.name, row.device.browser].filter(Boolean).join(', ') || 'Not recorded' : '-'}</td>
                                            <td className='ux-date'>{row.enrolledAt ? showDay(row.enrolledAt) : '-'}</td>
                                            <td className='ux-date'>{row.device?.lastUsedAt ? showDay(row.device.lastUsedAt) : '-'}</td>
                                            <td className='is-end'>{row.enrolled && !row.owner && !row.self ? <Button small onClick={() => setRemoving({ ...row, password: '', problem: '' })}>Remove the device</Button> : row.owner && row.enrolled ? <span className='ux-note'>Owner: reset by support</span> : null}</td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            </TableRoom>
                        )}</Paged>
                    )}
                </>
            )}
            {removing ? (
                <Dialog title={`Remove the two-step device of ${removing.name || removing.emailid}`} onClose={() => setRemoving(null)} onSubmit={remove}
                    footer={<><Button onClick={() => setRemoving(null)}>Cancel</Button><Button variant='danger' type='submit' disabled={!removing.password}>Remove the device</Button></>}>
                    {removing.problem ? <Notice tone='warn'>{removing.problem}</Notice> : null}
                    <p>{removing.device?.name ? `${removing.device.name} stops working for their sign-in.` : 'Their authenticator stops working for this sign-in.'} Every session they have open ends now, and they set up a new authenticator the next time they sign in.</p>
                    <Field label='Your own password' hint='To confirm it is you making this change.'>
                        <input type='password' autoComplete='current-password' value={removing.password} onChange={(event) => setRemoving({ ...removing, password: event.target.value })} />
                    </Field>
                </Dialog>
            ) : null}
        </Card>
    )
}

const EVENT_TEXT = {
    'attack-tool': 'Attack tool',
    probe: 'Looked for files that do not exist here',
    'ip-lockout': 'Too many wrong passwords from this address',
    'account-lockout': 'An account locked after wrong passwords',
    manual: 'Blocked by Enterprise Compute',
    'ban-skipped': 'Not blocked, as staff sign in from here',
}

/**
 * Failed sign-ins to this workspace, what else the platform saw from those
 * addresses, and the addresses this workspace has blocked. A block here stops
 * this workspace's staff sign-in and HRM only; blocking across the platform
 * stays with Enterprise Compute.
 */
const Security = ({ ask, say }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [query, setQuery] = useKept('securityQuery', '')
    const [blocking, setBlocking] = useState(null)
    const [unblocking, setUnblocking] = useState(null)
    const refresh = async () => {
        const resp = await ask('hrm/security/overview', {})
        if (resp.err || !resp.failures) { setProblem(resp.mess || 'The security view could not be loaded.'); return }
        setProblem('')
        setData(resp)
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const blockedHere = useMemo(() => new Set((data?.blocked || []).map((row) => row.ip)), [data])
    const platform = useMemo(() => new Set(data?.platformBlocked || []), [data])
    const failures = useMemo(() => {
        const words = query.trim().toLowerCase()
        return (data?.failures || []).filter((row) => !words || [row.ip, row.account, row.device].some((value) => String(value || '').toLowerCase().includes(words)))
    }, [data, query])
    const block = async () => {
        const resp = await ask('hrm/security/block', { ip: blocking.ip.trim(), reason: blocking.reason })
        if (resp.err) { setBlocking({ ...blocking, problem: resp.mess || 'It could not be blocked.' }); return }
        setBlocking(null)
        say('Address blocked for this workspace.')
        refresh()
    }
    const unblock = async () => {
        const resp = await ask('hrm/security/unblock', { ip: unblocking.ip })
        if (resp.err) { setUnblocking({ ...unblocking, problem: resp.mess || 'It could not be unblocked.' }); return }
        setUnblocking(null)
        say('Address unblocked.')
        refresh()
    }
    const where = (ip) => (
        <>
            {ip}
            {blockedHere.has(ip) ? <> <Tag tone='bad'>Blocked here</Tag></> : null}
            {platform.has(ip) ? <> <Tag tone='bad'>Blocked by Enterprise Compute</Tag></> : null}
        </>
    )
    if (!data) return <Card>{problem ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : <Loading label='Loading the security view' rows={5} />}</Card>
    const addresses = new Set(data.failures.map((row) => row.ip)).size
    return (
        <>
            <div className='ux-stats'>
                <Stat label='Failed sign-ins' value={data.failures.length} note={`Last ${data.days} days`} />
                <Stat label='Addresses they came from' value={addresses} />
                <Stat label='Blocked here' value={data.blocked.length} note={`You are on ${data.yourAddress}`} />
            </div>
            <Card title='Blocked addresses' description='Staff cannot sign in to this workspace or open HRM from these. The owner can still sign in from them, so a wrong block can be undone.'
                actions={<Button variant='primary' onClick={() => setBlocking({ ip: '', reason: '', problem: '' })}><IoAdd aria-hidden='true' /> Block an address</Button>}>
                {!data.blocked.length ? <Empty title='No addresses blocked' /> : (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Address</th><th className='hrm-why'>Why</th><th>Blocked by</th><th>On</th><th aria-label='Unblock' /></tr></thead>
                            <tbody>{data.blocked.map((row) => (
                                <tr key={row.ip}>
                                    <td>{row.ip}</td><td className='hrm-why'>{row.reason || '-'}</td><td>{row.by || '-'}</td><td className='ux-date'>{row.at ? showDay(row.at) : '-'}</td>
                                    <td className='is-end'><Button small onClick={() => setUnblocking({ ...row, problem: '' })}>Unblock</Button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}
            </Card>
            <Card title='Failed sign-ins' description={`Wrong passwords and codes for this workspace in the last ${data.days} days, newest first.`}>
                <div className='ux-toolbar'>
                    <SearchBox label='Search by address, account or device' value={query} onChange={(event) => setQuery(event.target.value)} />
                    <span className='ux-count' role='status'>{countOf(failures.length, 'failed sign-in', 'failed sign-ins')}</span>
                </div>
                {!failures.length ? <Empty title={data.failures.length ? 'Nothing matches' : 'No failed sign-ins'} /> : (
                    <Paged rows={failures} label='failed sign-ins' keepAs='security failures' resetKey={query}>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>When</th><th>Account tried</th><th>Address</th><th>Where</th><th className='hrm-why'>Device</th><th aria-label='Block' /></tr></thead>
                                <tbody>{page.map((row) => (
                                    <tr key={row.id}>
                                        <td className='ux-date'>{new Date(row.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                                        <td>{row.account || '-'}</td>
                                        <td>{where(row.ip)}</td>
                                        <td>{row.route || '-'}</td>
                                        <td className='hrm-why'>{row.device || '-'}</td>
                                        <td className='is-end'>{!blockedHere.has(row.ip) && row.ip !== data.yourAddress ? <Button small onClick={() => setBlocking({ ip: row.ip, reason: `Failed sign-ins for ${row.account || 'unknown accounts'}`, problem: '' })}>Block</Button> : null}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
            <Card title='What else came from these addresses' description='Events the platform recorded from the addresses above, across the whole service.'>
                {!data.events.length ? <Empty title='Nothing else recorded' /> : (
                    <Paged rows={data.events} label='events' keepAs='security events'>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>When</th><th>Address</th><th>What happened</th><th>Request</th></tr></thead>
                                <tbody>{page.map((row) => (
                                    <tr key={row.id}>
                                        <td className='ux-date'>{new Date(row.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                                        <td>{where(row.ip)}</td>
                                        <td>{EVENT_TEXT[row.kind] || row.kind}</td>
                                        <td>{row.path || '-'}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
            {blocking ? (
                <Dialog title='Block an address' onClose={() => setBlocking(null)} onSubmit={block}
                    footer={<><Button onClick={() => setBlocking(null)}>Cancel</Button><Button variant='danger' type='submit' disabled={!blocking.ip.trim() || !blocking.reason.trim()}>Block it</Button></>}>
                    {blocking.problem ? <Notice tone='warn'>{blocking.problem}</Notice> : null}
                    <p>Staff signing in from this address are refused, and HRM does not open from it. Other workspaces are not affected.</p>
                    <div className='ux-grid'>
                        <Field label='Address' hint={`One address, such as 102.89.1.20. You are on ${data.yourAddress}.`}><input maxLength={45} value={blocking.ip} onChange={(event) => setBlocking({ ...blocking, ip: event.target.value })} /></Field>
                        <Field label='Why' wide><input maxLength={300} value={blocking.reason} onChange={(event) => setBlocking({ ...blocking, reason: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
            {unblocking ? (
                <Dialog title={`Unblock ${unblocking.ip}`} onClose={() => setUnblocking(null)} onSubmit={unblock}
                    footer={<><Button onClick={() => setUnblocking(null)}>Cancel</Button><Button variant='primary' type='submit'>Unblock it</Button></>}>
                    {unblocking.problem ? <Notice tone='warn'>{unblocking.problem}</Notice> : null}
                    <p>Staff can sign in from this address again. It was blocked by {unblocking.by || 'an HR super admin'}{unblocking.reason ? `: ${unblocking.reason}` : ''}.</p>
                </Dialog>
            ) : null}
        </>
    )
}

const TwoStep = ({ ask, say, templates }) => {
    const [chosen, setChosen] = useState(null)
    const [problem, setProblem] = useState('')
    useEffect(() => { ask('hrm/twoStep/get', {}).then((resp) => (resp.err ? setProblem(resp.mess || 'It could not be loaded.') : setChosen(resp.templates))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async () => {
        const resp = await ask('hrm/twoStep/set', { templates: chosen })
        if (resp.err) { setProblem(resp.mess || 'It could not be saved.'); return }
        say('Two-step sign-in rule saved.')
    }
    if (!chosen) return <Card>{problem ? <Notice tone='warn'>{problem}</Notice> : <Loading label='Loading the two-step rule' rows={3} />}</Card>
    return (
        <>
            <Card title='Two-step sign-in' description='HR super admins always sign in with an authenticator code. Choose which other templates must too.' footer={<Button variant='primary' onClick={save}>Save</Button>}>
                {problem ? <Notice tone='warn'>{problem}</Notice> : null}
                <div className='hrm-keys'>
                    {templates.filter((template) => template.key !== 'super_admin' && !template.archived).map((template) => (
                        <Check key={template.key} label={template.name} checked={chosen.includes(template.key)} onChange={(event) => setChosen(event.target.checked ? [...chosen, template.key] : chosen.filter((key) => key !== template.key))} />
                    ))}
                </div>
            </Card>
            <TwoStepPeople ask={ask} say={say} />
        </>
    )
}

const Audit = ({ ask }) => {
    const [filters, setFilters] = useKept('auditFilters', { emailid: '', action: '', from: '', to: '' })
    const [rows, setRows] = useState(null)
    const [more, setMore] = useState(false)
    const [problem, setProblem] = useState('')
    const load = async (skip = 0) => {
        const resp = await ask('hrm/audit/list', { ...filters, skip, limit: 200 })
        if (resp.err) { setProblem(resp.mess || 'The audit log could not be loaded.'); return }
        setRows((now) => (skip ? [...(now || []), ...resp.rows] : resp.rows))
        setMore(resp.more)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const set = (event) => setFilters({ ...filters, [event.target.name]: event.target.value })
    return (
        <>
            <form className='ux-filters' onSubmit={(event) => { event.preventDefault(); setRows(null); load() }}>
                <Field label='Who'><input name='emailid' value={filters.emailid} onChange={set} /></Field>
                <Field label='Action'><input name='action' value={filters.action} onChange={set} placeholder='changed, refused, exited' /></Field>
                <Field label='From'><input type='date' name='from' max={filters.to || undefined} value={filters.from} onChange={set} /></Field>
                <Field label='To'><input type='date' name='to' min={filters.from || undefined} value={filters.to} onChange={set} /></Field>
                <div className='hrm-form-end'><Button type='submit' variant='primary'>Apply filters</Button></div>
            </form>
            <Card flush>
                {problem ? <LoadFailed onRetry={() => load()}>{problem}</LoadFailed> : !rows ? <Loading label='Loading the audit log' rows={6} /> : !rows.length ? <Empty title='Nothing recorded for these filters' /> : (
                    <Paged rows={rows} label='entries' keepAs='audit' more={more} onMore={() => load(rows.length)}>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Address</th></tr></thead>
                                <tbody>
                                    {page.map((row) => (
                                        <tr key={row.id}>
                                            <td className='ux-date'>{new Date(row.at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</td>
                                            <td>{row.emailid}</td>
                                            <td>{row.action === 'refused' ? <Tag tone='bad'>Refused</Tag> : row.action}</td>
                                            <td>{row.entity}{row.entityId ? ` ${row.entityId}` : ''}</td>
                                            <td>{row.ip}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
        </>
    )
}

const HrmAccess = ({ me, ask, say }) => {
    const parts = [
        ...(holds(me, 'user_management') ? [{ key: 'grants', label: 'Who holds what' }] : []),
        ...(hasRole(me, 'super_admin', 'hr_admin') ? [{ key: 'templates', label: 'Templates' }] : []),
        ...(me.superAdmin ? [{ key: 'network', label: 'Networks' }, { key: 'twoStep', label: 'Two-step sign-in' }, { key: 'security', label: 'Security' }] : []),
        ...(holds(me, 'audit_log_view') ? [{ key: 'audit', label: 'Audit log' }] : []),
    ]
    const [part, setPart] = useKept('accessPart', askedView('access', parts, parts[0]?.key || ''))
    const [keys, setKeys] = useState([])
    const [templates, setTemplates] = useState(null)
    const [locations, setLocations] = useState(new Map())
    const load = async () => {
        const [catalog, list, options] = await Promise.all([
            ask('hrm/keys', {}),
            hasRole(me, 'super_admin', 'hr_admin') ? ask('hrm/templates/list', {}) : { templates: [] },
            ask('hrm/lists/options', { lists: ['locations'] }),
        ])
        setKeys(catalog.keys || [])
        setTemplates(list.templates || [])
        setLocations(new Map((options.lists?.locations || []).map((entry) => [entry.id, entry.name])))
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    if (!parts.length) return <Card><Empty title='Nothing here for you'>Access is managed by HR super admins and holders of the HRM logins permission.</Empty></Card>
    const current = parts.some((item) => item.key === part) ? part : parts[0].key
    return (
        <>
            <Tabs label='Access' items={parts} value={current} onChange={setPart} />
            {!templates ? <Card><Loading label='Loading' rows={4} /></Card>
                : current === 'grants' ? <Grants me={me} ask={ask} say={say} keys={keys} templates={templates} locations={locations} />
                    : current === 'templates' ? <Templates me={me} ask={ask} say={say} keys={keys} templates={templates} onChanged={load} />
                        : current === 'network' ? <Network me={me} ask={ask} say={say} />
                            : current === 'twoStep' ? <TwoStep ask={ask} say={say} templates={templates} />
                            : current === 'security' ? <Security ask={ask} say={say} />
                                : <Audit ask={ask} />}
        </>
    )
}

export default HrmAccess
