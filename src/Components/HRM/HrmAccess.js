import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Switch, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { countOf, hasRole, holds, showDay } from './hrmShared'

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

const Grants = ({ me, ask, say, keys, templates, locations }) => {
    const [rows, setRows] = useState(null)
    const [problem, setProblem] = useState('')
    const [query, setQuery] = useKept('grantQuery', '')
    const [editing, setEditing] = useState(null)
    const [exporting, setExporting] = useState(false)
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
                {rows?.length ? <Button small onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
            </div>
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
        <Card title='Two-step sign-in' description='HR super admins always sign in with an authenticator code. Choose which other templates must too.' footer={<Button variant='primary' onClick={save}>Save</Button>}>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            <div className='hrm-keys'>
                {templates.filter((template) => template.key !== 'super_admin' && !template.archived).map((template) => (
                    <Check key={template.key} label={template.name} checked={chosen.includes(template.key)} onChange={(event) => setChosen(event.target.checked ? [...chosen, template.key] : chosen.filter((key) => key !== template.key))} />
                ))}
            </div>
        </Card>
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
        ...(me.superAdmin ? [{ key: 'network', label: 'Networks' }, { key: 'twoStep', label: 'Two-step sign-in' }] : []),
        ...(holds(me, 'audit_log_view') ? [{ key: 'audit', label: 'Audit log' }] : []),
    ]
    const [part, setPart] = useKept('accessPart', parts[0]?.key || '')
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
                                : <Audit ask={ask} />}
        </>
    )
}

export default HrmAccess
