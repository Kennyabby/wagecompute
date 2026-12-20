import { useBCAccess } from './bcAccess'
import { useEffect, useState } from 'react'
import StatCard from '../Shared/ui/StatCard'
import StatCardGrid from '../Shared/ui/StatCardGrid'
import { formatAgo, formatDateTime, formatDuration } from './bcFormat'
import { confirmAction } from '../../Resources/confirmAction'
import { Paged, TableRoom } from '../Shared/ui/kit'

const RUN_STATUS = {
    running: 'Running',
    completed: 'Completed',
    completed_with_errors: 'Completed with errors',
    failed: 'Failed',
    cancelled: 'Cancelled',
    interrupted: 'Interrupted',
}

const MODE_LABEL = { incremental: 'Sync', verify: 'Check for changes', full: 'Full reload' }
const GROUP_LABEL = { ledger: 'Ledgers', master: 'Master data', document: 'Open documents', postedDocument: 'Posted documents' }
const GROUP_ORDER = ['ledger', 'master', 'document', 'postedDocument']

const statusTone = (status) => {
    if (status === 'completed') return 'ok'
    if (status === 'running') return 'info'
    if (status === 'failed' || status === 'completed_with_errors' || status === 'interrupted') return 'error'
    return 'muted'
}

// What one dataset row says in its status column.
const describeDataset = (config, state, progress) => {
    if (progress?.status === 'running') return { tone: 'info', text: progress.phase === 'checking' ? 'Checking for changes' : 'Syncing' }
    if (!config?.available) return { tone: 'muted', text: 'Not published in Business Central' }
    if (!config.enabled) return { tone: 'muted', text: 'Switched off' }
    if (config.missingRequired?.length) return { tone: 'error', text: `Needs field mapping: ${config.missingRequired.join(', ')}` }
    if (state?.lastError) return { tone: 'error', text: state.lastError }
    if (!state?.lastSyncedAt) return { tone: 'muted', text: 'Not synced yet' }
    if (state.outOfStep) return { tone: 'error', text: `Out of step: Business Central has ${state.bcCount?.toLocaleString()} rows, the copy has ${state.localCount?.toLocaleString()}` }
    return { tone: 'ok', text: 'In step with Business Central' }
}

const megabytes = (bytes) => `${((bytes || 0) / 1048576).toLocaleString(undefined, { maximumFractionDigits: 0 })} MB`
const summaryLine = (label, state) => {
    if (!state?.rebuiltAt) return `${label}: not built yet. The next sync builds it, and until then reports add up the entries themselves, which is slower.`
    return `${label}: up to date as of ${formatDateTime(state.rebuiltAt)}${state.pendingFrom ? `, with entries from ${state.pendingFrom} waiting for the next sync` : ''}.`
}

const BCSync = ({ api, connection, datasets, status, history, canManage, onStart, onCancel, busy, onGoTo }) => {
    const { can } = useBCAccess()
    // Re-render once a minute so "5 min ago" keeps moving while the page is open.
    const [, setTick] = useState(0)
    useEffect(() => {
        const timer = setInterval(() => setTick((value) => value + 1), 60000)
        return () => clearInterval(timer)
    }, [])

    // Size and indexes of the stored copy, asked for again after each run.
    const [storage, setStorage] = useState(null)
    const lastFinished = connection.lastSyncFinishedAt || 0
    useEffect(() => {
        let active = true
        api.getSyncStorage?.().then((response) => { if (active) setStorage(response.storage) }).catch(() => {})
        return () => { active = false }
    }, [api, lastFinished])

    const run = status?.run
    const running = !!status?.running
    const state = status?.state || {}
    const progressByKey = running ? run?.datasets || {} : {}

    const usable = datasets.filter((dataset) => {
        const config = connection.datasets?.[dataset.key]
        return config?.available && config.enabled && !config.missingRequired?.length
    })
    const finished = running ? Object.values(run.datasets).filter((entry) => !['pending', 'running'].includes(entry.status)).length : 0
    const total = running ? Object.keys(run.datasets).length : 0
    const lastVerified = Math.max(0, ...usable.map((dataset) => state[dataset.key]?.lastVerifiedAt || 0))
    const outOfStepKeys = usable.filter((dataset) => state[dataset.key]?.outOfStep).map((dataset) => dataset.key)
    const outOfStep = outOfStepKeys.length
    // One table read again from the start. A ledger can hold millions of
    // entries, so that one is confirmed first; setup and master tables are small.
    const reloadTable = async (dataset) => {
        if (dataset.group === 'ledger' && !await confirmAction(`Read every row of "${dataset.label}" again from Business Central? On a large company this can take a long time.`)) return
        onStart('full', [dataset.key])
    }
    const canReload = can('sync.full')
    const tableUsable = (key) => usable.some((dataset) => dataset.key === key)

    return (
        <div className='bc-page'>
            <StatCardGrid min={200}>
                <StatCard label='Last sync' value={formatAgo(connection.lastSyncFinishedAt)} description={connection.lastSyncFinishedAt ? formatDateTime(connection.lastSyncFinishedAt) : 'No sync has run yet'} />
                <StatCard label='Last full check' value={formatAgo(lastVerified)} description='Every row in Business Central compared with the stored copy' />
                <StatCard label='Tables out of step' value={outOfStep} tone={outOfStep ? 'error' : 'success'} description={outOfStep ? 'Row counts differ from Business Central' : 'Row counts match Business Central'} />
                <StatCard
                    label='Automatic sync'
                    value={connection.autoSync === false ? 'Off' : `Every ${connection.syncIntervalMinutes || 60} min`}
                    description={connection.verifyIntervalHours === 0 ? 'Scheduled full check is off' : `Full check every ${connection.verifyIntervalHours || 24} hr`}
                />
            </StatCardGrid>

            <section className='bc-card'>
                <div className='bc-sync-actions'>
                    <div>
                        <h3>{running ? `${MODE_LABEL[run.mode]} in progress` : 'Sync with Business Central'}</h3>
                        {running ? (
                            <p className='bc-muted'>
                                {finished} of {total} tables done.
                                {' '}{run.totals.fetched.toLocaleString()} rows read, {run.totals.scanned.toLocaleString()} checked,
                                {' '}{(run.totals.changed + run.totals.removed).toLocaleString()} differences found.
                            </p>
                        ) : (
                            <p className='bc-muted'>
                                Sync reads what is new. Check for changes also compares every existing row with Business Central.
                                Full reload reads everything again from the start.
                            </p>
                        )}
                    </div>
                    <div className='bc-actions'>
                        {running ? (
                            can('sync.run') ? <button type='button' className='ux-btn is-danger' disabled={busy} onClick={onCancel}>Cancel</button> : null
                        ) : (
                            <>
                                {can('sync.run') && <button type='button' className='ux-btn is-primary' disabled={busy || !usable.length} onClick={() => onStart('incremental')}>Sync now</button>}
                                {can('sync.run') && <button type='button' className='ux-btn' disabled={busy || !usable.length} onClick={() => onStart('verify')}>Check for changes</button>}
                                {can('sync.full') && <button type='button' className='ux-btn' disabled={busy || !usable.length} onClick={() => onStart('full')}>Full reload</button>}
                            </>
                        )}
                    </div>
                </div>
                {running && (
                    <div className='bc-progress' role='progressbar' aria-valuemin={0} aria-valuemax={total} aria-valuenow={finished}>
                        <div style={{ width: `${total ? (finished / total) * 100 : 0}%` }} />
                    </div>
                )}
                {!running && run?.status && run.status !== 'completed' && (
                    <div className={`ux-notice bc-notice ${run.status === 'cancelled' ? '' : 'is-warn'}`}>
                        The last run ended as "{RUN_STATUS[run.status] || run.status}"{run.error ? `: ${run.error}` : '.'}
                    </div>
                )}
                {!running && outOfStep > 0 && (
                    <div className='ux-notice is-warn bc-notice bc-sync-repair'>
                        <span>
                            {outOfStep === 1 ? 'One table holds' : `${outOfStep} tables hold`} a different number of rows from Business Central.
                            {' '}Repair compares every row of {outOfStep === 1 ? 'it' : 'them'} with Business Central, reads what is missing or different, and removes what Business Central no longer has.
                            {canReload ? ' If a table is still out of step after that, use Reload on its row to read it again from the start.' : ''}
                        </span>
                        {can('sync.run') && <button type='button' className='ux-btn' disabled={busy} onClick={() => onStart('verify', outOfStepKeys)}>Repair {outOfStep === 1 ? 'this table' : 'these tables'}</button>}
                    </div>
                )}
                {!usable.length && (
                    <div className='ux-notice bc-notice'>
                        No table is ready to sync.
                        {' '}{canManage
                            ? <button type='button' className='ux-btn is-quiet is-small' onClick={() => onGoTo('connection')}>Open Connection</button>
                            : 'Ask an admin to finish the connection setup.'}
                    </div>
                )}
            </section>

            {GROUP_ORDER.map((group) => {
                const rows = datasets.filter((dataset) => dataset.group === group && connection.datasets?.[dataset.key]?.available)
                if (!rows.length) return null
                return (
                    <section key={group} className='bc-card'>
                        <h3>{GROUP_LABEL[group]}</h3>
                        <TableRoom>
                            <table className='ux-table'>
                                <thead>
                                    <tr>
                                        <th>Table</th>
                                        <th className='is-num'>Rows</th>
                                        <th>Last synced</th>
                                        <th>Last full check</th>
                                        <th>Status</th>
                                        {canReload && <th aria-label='Actions' />}
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((dataset) => {
                                        const datasetState = state[dataset.key] || {}
                                        const progress = progressByKey[dataset.key]
                                        const description = describeDataset(connection.datasets[dataset.key], datasetState, progress)
                                        return (
                                            <tr key={dataset.key}>
                                                <td>{dataset.label}</td>
                                                <td className='is-num'>{datasetState.rowCount !== undefined ? datasetState.rowCount.toLocaleString() : ''}</td>
                                                <td>{formatAgo(datasetState.lastSyncedAt)}</td>
                                                <td>{formatAgo(datasetState.lastVerifiedAt)}</td>
                                                <td>
                                                    <span className={`bc-status bc-status-${description.tone}`}>{description.text}</span>
                                                    {progress?.status === 'running' && (
                                                        <span className='bc-sub'>{progress.fetched.toLocaleString()} read, {progress.scanned.toLocaleString()} checked</span>
                                                    )}
                                                </td>
                                                {canReload && (
                                                    <td>
                                                        {tableUsable(dataset.key) && (
                                                            <button type='button' className='ux-btn is-quiet is-small' disabled={busy || running} title='Read this table again from the start and remove rows Business Central no longer has' onClick={() => reloadTable(dataset)}>Reload</button>
                                                        )}
                                                    </td>
                                                )}
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </TableRoom>
                    </section>
                )
            })}

            {storage && (
                <section className='bc-card'>
                    <h3>Storage and speed</h3>
                    <p className='bc-muted'>
                        The stored copy takes {megabytes(storage.totalStorageBytes)} in the database. Check this against your database plan: a full database stops every sync.
                    </p>
                    <ul className='bc-sync-health'>
                        <li>
                            {storage.indexes.every((entry) => !entry.missing.length)
                                ? `All ${storage.indexes.length} stored tables have their indexes.`
                                : `Tables missing an index (the next sync adds them): ${storage.indexes.filter((entry) => entry.missing.length).map((entry) => `${entry.dataset} (${entry.missing.join(', ')})`).join('; ')}.`}
                        </li>
                        <li>{summaryLine('Item summary', storage.summaries.items)}</li>
                        <li>{summaryLine('G/L summary, which account balances are read from', storage.summaries.generalLedger)}</li>
                        <li>Largest tables: {storage.largest.map((entry) => `${entry.name.replace(/^BC_?/, '')} ${megabytes(entry.storageBytes)}`).join(', ')}.</li>
                    </ul>
                </section>
            )}

            <section className='bc-card'>
                <h3>Recent runs</h3>
                {history.length === 0 ? <p className='ux-empty'>No runs yet.</p> : (
                    <Paged rows={history} label='runs' size={10}>
                        {(page) => (
                        <table className='ux-table'>
                            <thead>
                                <tr>
                                    <th>Started</th>
                                    <th>Type</th>
                                    <th>Started by</th>
                                    <th>Took</th>
                                    <th className='is-num'>Rows read</th>
                                    <th className='is-num'>New</th>
                                    <th className='is-num'>Changed</th>
                                    <th className='is-num'>Removed</th>
                                    <th>Result</th>
                                </tr>
                            </thead>
                            <tbody>
                                {page.map((entry) => (
                                    <tr key={entry.id}>
                                        <td data-label='Started'>{formatDateTime(entry.startedAt)}</td>
                                        <td data-label='Type'>{MODE_LABEL[entry.mode] || entry.mode}</td>
                                        <td data-label='Started by'>{entry.trigger === 'schedule' ? 'Schedule' : (entry.startedBy || 'Manual')}</td>
                                        <td data-label='Took'>{entry.finishedAt ? formatDuration(entry.finishedAt - entry.startedAt) : ''}</td>
                                        <td data-label='Rows read' className='is-num'>{entry.totals.fetched.toLocaleString()}</td>
                                        <td data-label='New' className='is-num'>{entry.totals.added.toLocaleString()}</td>
                                        <td data-label='Changed' className='is-num'>{entry.totals.changed.toLocaleString()}</td>
                                        <td data-label='Removed' className='is-num'>{entry.totals.removed.toLocaleString()}</td>
                                        <td data-label='Result'><span className={`bc-status bc-status-${statusTone(entry.status)}`}>{RUN_STATUS[entry.status] || entry.status}</span></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        )}
                    </Paged>
                )}
            </section>
        </div>
    )
}

export default BCSync
