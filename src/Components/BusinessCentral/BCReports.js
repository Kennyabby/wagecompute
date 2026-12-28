import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import BCCustomise from './BCCustomise'
import { keepToLimits, useBCAccess } from './bcAccess'
import { useUrlState } from './bcUrl'
import ContextProvider from '../../Resources/ContextProvider'
import { StatCard, StatCardGrid } from './bcUi'
import BCChart from './BCChart'
import BCDataTable, { isNumericColumn } from './BCDataTable'
import BCBuilder from './BCBuilder'
import BCDrillModal from './BCDrillModal'
import BCReconcile from './BCReconcile'
import { companyInfoFrom, dateRangeFrom, exportTable } from './bcExport'
import { whereFromDefinition } from '../../utils/exportAddress'
import BCFilterBar, { initialFilterValues } from './BCFilterBar'
import { formatKpi, formatValue } from './bcFormat'
import BCPreparing, { BCUpdating, usePreparingRetry } from './BCPreparing'
import { Button, Dialog, Field, Loading, Notice } from '../Shared/ui/kit'
import { AskEpsilonButton } from '../Epsilon/askEpsilon'

// The period and filters of a report, for a question to Epsilon.
const periodOfParams = (given) => {
    const params = given || {}
    const parts = []
    if (params.from && params.to) parts.push(` for ${params.from} to ${params.to}`)
    else if (params.asOf) parts.push(` as of ${params.asOf}`)
    ;['branches', 'locations'].forEach((key) => { if (params[key]?.length) parts.push(`, ${key === 'branches' ? 'branch' : 'location'} ${params[key].join(', ')}`) })
    return parts.join('')
}

// Filter values written out for the export header, so a printed report says
// what it was filtered to.
const describeFilters = (definition, params, lookups) => {
    const described = {}
    definition.filters.forEach((filter) => {
        const value = params[filter.key]
        if (filter.type === 'multi' && value?.length) {
            const options = filter.options || lookups?.[filter.lookup] || []
            described[filter.label] = value.map((entry) => options.find((option) => option.value === entry)?.label || entry).join(', ')
        } else if (filter.type === 'select') {
            described[filter.label] = filter.options.find((option) => option.value === value)?.label || value
        } else if (filter.type === 'toggle' && value) {
            described[filter.label] = 'Yes'
        } else if ((filter.type === 'number' || filter.type === 'text') && value !== '' && value !== undefined) {
            described[filter.label] = value
        }
    })
    return described
}

// A short description of a row for the breakdown heading: its first few
// text columns, e.g. "FG-75CL, Bottled water 75cl, Sales depot".
const describeRow = (columns, row) => columns
    .filter((column) => !isNumericColumn(column) && column.type !== 'date' && row[column.key])
    .slice(0, 3)
    .map((column) => row[column.key])
    .join(', ')

const ReportViewer = ({ api, definition, lookups, lastSyncedAt, onBack, onLoaded, preset, onChanged, notify, onOpenReport }) => {
    const { can, limits } = useBCAccess()
    // Editing a report covers its look and its reconciliation, each a permission.
    const mayEdit = can('reports.edit') || can('recon.configure')
    const context = useContext(ContextProvider)
    const { setAlert, setAlertState, setAlertTimeout } = context
    const [drill, setDrill] = useState(null)
    // `preset` carries filters over from wherever the report was opened,
    // such as the dashboard's period. Only values this report has a filter
    // for are taken.
    const [values, setValues] = useState(() => {
        const initial = initialFilterValues(definition.filters, limits)
        // Starting values this workspace saved for the report, then whatever
        // the report was opened with.
        Object.entries({ ...(definition.savedDefaults || {}), ...(preset || {}) }).forEach(([key, value]) => {
            if (key in initial && value !== undefined && value !== null) initial[key] = value
        })
        // Saved starting values and carried-over ones still stay inside the
        // user's limits.
        return keepToLimits(initial, definition.filters, limits)
    })
    const [report, setReport] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [lotNumbers, setLotNumbers] = useState(null)
    const [exporting, setExporting] = useState('')
    const [customising, setCustomising] = useState(false)
    const { preparing, updating, awaitData } = usePreparingRetry()

    const run = useCallback(async (params) => {
        setLoading(true)
        setError('')
        try {
            // A kept answer is shown first. The fresh one replaces it without
            // closing a breakdown someone has open in the meantime.
            const response = await awaitData(() => api.runReport(definition.key, params), (fresh) => setReport(fresh.report))
            setDrill(null)
            setReport(response.report)
            if (onLoaded) onLoaded()
        } catch (failure) {
            setError(failure.message)
        } finally {
            setLoading(false)
        }
    }, [api, definition.key, awaitData, onLoaded])

    // Runs once with the default filters when the report opens, and again
    // when a sync brings in new data. Later runs are started with the button.
    useEffect(() => {
        run(values)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [run, lastSyncedAt])

    // A report someone built has filters of its own, and the values to
    // choose from come back with the report itself.
    const filters = useMemo(() => definition.filters.map((filter) => {
        const found = (report?.meta?.prompts || []).find((prompt) => prompt.key === filter.key)
        return found ? { ...filter, options: found.options } : filter
    }), [definition.filters, report])
    const reportLookups = useMemo(() => (
        lotNumbers === null ? lookups : { ...lookups, lotNumbers }
    ), [lookups, lotNumbers])

    useEffect(() => {
        if (!definition.filters.some((filter) => filter.lookup === 'lotNumbers')) return undefined
        let active = true
        api.getLotNumbers()
            .then((response) => { if (active) setLotNumbers(response.lots || []) })
            .catch((failure) => { if (active) setError(failure.message) })
        return () => { active = false }
    }, [api, definition.key, definition.filters])

    const exportReport = async (kind) => {
        if (!report) return
        setExporting(kind)
        try {
            await exportTable({
                kind,
                title: `${report.title} (Business Central)`,
                columns: report.columns,
                rows: report.rows,
                totals: report.totals,
                dateRange: dateRangeFrom(report.params),
                filters: describeFilters(definition, report.params, lookups),
                companyInfo: companyInfoFrom(context),
                where: whereFromDefinition(definition, report.params),
            })
        } catch (failure) {
            setAlertState('error')
            setAlert('The export could not be created. Please try again.')
            setAlertTimeout(5000)
        } finally {
            setExporting('')
        }
    }

    return (
        <div className='bc-page'>
            <div className='bc-report-head'>
                <div>
                    <button type='button' className='ux-btn is-quiet is-small' onClick={onBack}>&larr; All reports</button>
                    <h2>{definition.title}</h2>
                    <p className='bc-muted'>{definition.description}</p>
                </div>
                <div className='bc-actions'>
                    {mayEdit && !definition.custom && <button type='button' className='ux-btn' aria-expanded={customising} onClick={() => setCustomising(!customising)}>Edit report</button>}
                    <button type='button' className='ux-btn' disabled={!can('reports.export') || !report?.rows.length || !!exporting} onClick={() => exportReport('excel')}>{exporting === 'excel' ? 'Exporting...' : 'Export to Excel'}</button>
                    <button type='button' className='ux-btn' disabled={!can('reports.export') || !report?.rows.length || !!exporting} onClick={() => exportReport('pdf')}>{exporting === 'pdf' ? 'Exporting...' : 'Download as PDF'}</button>
                    {report && <AskEpsilonButton question={`Explain the ${definition.title} report (key ${definition.key})${periodOfParams(report.params)}: what it shows, what stands out, and what I should check.`}>Ask Epsilon about this report</AskEpsilonButton>}
                </div>
            </div>

            {customising && report && <BCCustomise api={api} definition={definition} report={report} values={values} notify={notify || (() => {})} onClose={() => setCustomising(false)} onSaved={() => { setCustomising(false); if (onChanged) onChanged(); run(values) }} />}

            <BCFilterBar filters={filters} values={values} onChange={setValues} lookups={reportLookups} onSubmit={() => run(values)} busy={loading} years={lookups?.years} />

            {error && <Notice tone='warn' title='The report could not be run' action={<Button small onClick={() => run(values)}>Try again</Button>}>{error}</Notice>}
            <BCPreparing progress={preparing} />
            <BCUpdating since={updating} />
            {!report && loading && !preparing && <Loading label='Running the report' />}

            {report && (
                <div className={`bc-page ${loading ? 'bc-stale' : ''}`}>
                    {report.kpis.length > 0 && (
                        <StatCardGrid min={170}>
                            {report.kpis.map((kpi) => (
                                <StatCard
                                    key={kpi.key}
                                    label={kpi.label}
                                    value={<span title={formatValue(kpi.value, kpi.format)}>{formatKpi(kpi.value, kpi.format)}</span>}
                                    description={kpi.hint}
                                />
                            ))}
                        </StatCardGrid>
                    )}
                    {report.charts.length > 0 && (
                        <div className='bc-chart-grid'>
                            {report.charts.map((chart) => <BCChart key={chart.key} chart={chart} />)}
                        </div>
                    )}
                    {report.meta?.note && <div className='ux-notice bc-notice'>{report.meta.note}</div>}
                    {/* Another report that takes this one further, such as the
                        check behind a balance sheet that does not balance. */}
                    {onOpenReport && report.meta?.links?.length > 0 && (
                        <div className='bc-actions'>
                            {report.meta.links.map((link) => (
                                <button key={link.report} type='button' className='ux-btn is-primary' onClick={() => onOpenReport(link.report, link.params)}>{link.label}</button>
                            ))}
                        </div>
                    )}
                    <section className='bc-card'>
                        {report.columns.some((column) => column.drill) && report.rows.length > 0 && (
                            <p className='bc-muted'>Click any underlined figure to see the entries that make it up.</p>
                        )}
                        <BCDataTable
                            columns={report.columns}
                            rows={report.rows}
                            totals={report.totals}
                            onDrill={(row, column) => setDrill({ row, column, caption: describeRow(report.columns, row) })}
                        />
                    </section>
                    {/* Below the report, since its results can run long. */}
                    {definition.reconcile && can('recon.import') && report.rows && <BCReconcile key={`${definition.key}:${JSON.stringify(report.params)}`} api={api} definition={definition} report={report} companyInfo={companyInfoFrom(context)} />}
                </div>
            )}
            {drill && report && (
                <BCDrillModal
                    api={api}
                    report={report}
                    target={drill}
                    filters={describeFilters(definition, report.params, lookups)}
                    where={whereFromDefinition(definition, report.params)}
                    onClose={() => setDrill(null)}
                />
            )}
        </div>
    )
}

/**
 * Asks before a built report is deleted. A click on OK is too easy to make by
 * accident for something that cannot be brought back, so the report's name
 * has to be typed out first. The box says what will be lost.
 */
export const DeleteReportDialog = ({ report, busy, onConfirm, onCancel }) => {
    const [typed, setTyped] = useState('')
    const matches = typed.trim().toLowerCase() === report.title.trim().toLowerCase()
    return (
        <Dialog
            title={`Delete "${report.title}"?`}
            onClose={() => { if (!busy) onCancel() }}
            onSubmit={() => { if (matches && !busy) onConfirm() }}
            footer={(
                <>
                    <Button disabled={busy} onClick={onCancel}>Keep the report</Button>
                    <Button type='submit' variant='danger' disabled={!matches || busy}>{busy ? 'Deleting...' : 'Delete for good'}</Button>
                </>
            )}
        >
            <p>
                This {report.custom?.draft ? 'draft' : 'report'} and everything set up in it will be removed for good: its rows, figures, formulas, filters, tiles and chart.
                {report.custom?.pinned ? ' It will also disappear from the dashboard.' : ''}
                {report.custom?.draft ? '' : ' Nobody will be able to run it any more.'} It cannot be brought back.
            </p>
            <p>The data in Business Central is not touched.</p>
            <Field label={<>To confirm, type the report's name: <strong>{report.title}</strong></>}>
                <input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} aria-label='Type the report name to confirm' autoComplete='off' />
            </Field>
        </Dialog>
    )
}

const BCReports = ({ api, lookups, lastSyncedAt, openKey, openPreset, onOpenKey, onOpenReport, onGoTo, onLoaded, notify = () => {} }) => {
    const { can } = useBCAccess()
    const [catalogue, setCatalogue] = useState(null)
    const [error, setError] = useState('')
    const [search, setSearch] = useState('')
    // The builder: null when closed, { saved } while a report is being made
    // or edited. `version` makes the list load again after a save or delete.
    // Which one is open is kept in the address ("new", or the saved report's
    // id), so a refresh reopens it.
    const [building, setBuildingState] = useState(null)
    const [builderInUrl, setBuilderInUrl] = useUrlState('builder', '')
    const setBuilding = useCallback((next) => {
        setBuildingState(next)
        setBuilderInUrl(next ? (next.saved?.id || 'new') : '')
    }, [setBuilderInUrl])
    useEffect(() => {
        if (!builderInUrl) { setBuildingState(null); return undefined }
        if (builderInUrl === 'new') { setBuildingState((current) => current || {}); return undefined }
        if (building?.saved?.id === builderInUrl) return undefined
        let active = true
        api.getSavedReports()
            .then((response) => {
                if (!active) return
                const saved = response.reports.find((entry) => entry.id === builderInUrl)
                if (saved) setBuildingState({ saved })
                else setBuilderInUrl('')
            })
            .catch(() => { if (active) setBuilderInUrl('') })
        return () => { active = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [api, builderInUrl])
    const [version, setVersion] = useState(0)

    useEffect(() => {
        let active = true
        api.getReports()
            .then((response) => { if (active) setCatalogue(response) })
            .catch((failure) => { if (active) setError(failure.message) })
        return () => { active = false }
    }, [api, lastSyncedAt, version])

    const [toDelete, setToDelete] = useState(null)
    const [deleting, setDeleting] = useState(false)
    const edit = async (report) => {
        try {
            const saved = (await api.getSavedReports()).reports.find((entry) => entry.id === report.custom.id)
            if (saved) setBuilding({ saved })
            else { notify('error', 'That report no longer exists.'); setVersion((current) => current + 1) }
        } catch (failure) {
            notify('error', failure.message)
        }
    }
    // Runs only from the confirmation box, once the name has been typed.
    const remove = async (report) => {
        setDeleting(true)
        try {
            await api.deleteReport(report.custom.id)
            notify('success', `"${report.title}" deleted.`)
            setVersion((current) => current + 1)
        } catch (failure) {
            notify('error', failure.message)
        } finally {
            setDeleting(false)
            setToDelete(null)
        }
    }

    const selected = useMemo(() => catalogue?.reports.find((report) => report.key === openKey && report.available), [catalogue, openKey])

    // Pins are this person's own. The list changes at once and goes back if
    // the server refuses, with the reason.
    const [pinning, setPinning] = useState('')
    const pinnedKeys = catalogue?.pinned || []
    const togglePin = async (report) => {
        const pinned = !pinnedKeys.includes(report.key)
        const before = catalogue
        setPinning(report.key)
        setCatalogue({ ...catalogue, pinned: pinned ? [...pinnedKeys, report.key] : pinnedKeys.filter((key) => key !== report.key) })
        try {
            const response = await api.pinReport(report.key, pinned)
            setCatalogue((current) => (current ? { ...current, pinned: response.pinned } : current))
        } catch (failure) {
            setCatalogue(before)
            notify('error', failure.message)
        } finally {
            setPinning('')
        }
    }

    if (building) {
        return (
            <BCBuilder
                api={api}
                saved={building.saved || null}
                notify={notify}
                onClose={() => { setBuilding(null); setVersion((current) => current + 1) }}
                onSaved={(report) => { setBuilding(null); setVersion((current) => current + 1); onOpenKey(`custom:${report.id}`) }}
                // A draft may have been saved while it was open, so the list is read again.
            />
        )
    }

    if (selected) {
        return <ReportViewer key={`${selected.key}:${openPreset?.stamp || ''}`} api={api} definition={selected} lookups={lookups} lastSyncedAt={lastSyncedAt} onBack={() => onOpenKey(null)} onLoaded={onLoaded} preset={openPreset?.values} notify={notify} onOpenReport={onOpenReport} onChanged={() => setVersion((current) => current + 1)} />
    }

    const needle = search.trim().toLowerCase()
    const matches = (report) => !needle || report.title.toLowerCase().includes(needle) || report.description.toLowerCase().includes(needle)
    const byKey = new Map((catalogue?.reports || []).map((report) => [report.key, report]))
    const pinnedReports = pinnedKeys.map((key) => byKey.get(key)).filter((report) => report && matches(report))

    const renderReport = (report) => {
        const isPinned = pinnedKeys.includes(report.key)
        return (
            <div key={report.key} className='bc-report-own'>
                <button
                    type='button'
                    className='bc-card bc-report-card'
                    disabled={!report.available}
                    onClick={() => onOpenKey(report.key)}
                >
                    <strong>{report.title}</strong>
                    <span>{report.description}</span>
                    {report.custom?.pinned && <span className='bc-report-reason'>Shown on the dashboard</span>}
                    {report.custom?.draft && <span className='bc-report-reason'>Draft: only you can see it. Press Continue to carry on.</span>}
                    {/* "Yet" is wrong for a built report that cannot be kept to this person's limits: it will not open for them until those change. */}
                    {!report.available && !report.custom?.draft && <span className='bc-report-reason'>{report.limited ? 'Not open to you' : 'Not available yet'}: {report.reason}</span>}
                </button>
                <span className='bc-report-own-actions'>
                    <button type='button' className='ux-btn is-quiet is-small' aria-pressed={isPinned} disabled={pinning === report.key} onClick={() => togglePin(report)} title={isPinned ? 'Take it off your pinned reports' : 'List it first, at the top of this page, for you only'}>
                        {isPinned ? 'Unpin' : 'Pin to the top'}
                    </button>
                    {/* A report someone built can also be changed or deleted. */}
                    {report.custom && can('builder.use') && <button type='button' className='ux-btn is-quiet is-small' onClick={() => edit(report)}>{report.custom.draft ? 'Continue' : 'Edit'}</button>}
                    {report.custom && can('builder.save') && <button type='button' className='ux-btn is-quiet is-small' onClick={() => setToDelete(report)}>Delete</button>}
                    {report.custom?.createdBy && <span className='bc-muted'>By {report.custom.createdBy}</span>}
                </span>
            </div>
        )
    }

    return (
        <div className='bc-page'>
            {toDelete && <DeleteReportDialog report={toDelete} busy={deleting} onConfirm={() => remove(toDelete)} onCancel={() => setToDelete(null)} />}
            {error && <Notice tone='warn' title='The reports could not be loaded' action={<Button small onClick={() => { setError(''); setVersion((was) => was + 1) }}>Try again</Button>}>{error}</Notice>}
            {!catalogue && !error && <Loading label='Loading reports' />}
            {catalogue && (
                <>
                    <div className='bc-report-head'>
                        <input className='ux-input bc-search' placeholder='Search reports' value={search} onChange={(event) => setSearch(event.target.value)} aria-label='Search reports' />
                        <div className='bc-actions'>
                            {can('builder.use') && <button type='button' className='ux-btn is-primary' onClick={() => setBuilding({})}>Build a report</button>}
                        </div>
                    </div>
                    {pinnedReports.length > 0 && (
                        <section className='bc-domain bc-domain-pinned' aria-label='Your pinned reports'>
                            <h2>Your pinned reports</h2>
                            <div className='bc-report-grid'>{pinnedReports.map(renderReport)}</div>
                        </section>
                    )}
                    {catalogue.domains.map((domain) => {
                        // A pinned report is listed once, at the top.
                        const reports = catalogue.reports.filter((report) => report.domain === domain.key && matches(report) && !pinnedKeys.includes(report.key))
                        if (!reports.length) return null
                        return (
                            <section key={domain.key} className='bc-domain'>
                                <h2>{domain.label}</h2>
                                <div className='bc-report-grid'>
                                    {reports.map(renderReport)}
                                </div>
                            </section>
                        )
                    })}
                    {catalogue.reports.some((report) => !report.available) && (
                        <p className='bc-muted'>
                            Reports that are not available yet need a page that is not published, mapped or synced.
                            {' '}<button type='button' className='ux-btn is-quiet is-small' onClick={() => onGoTo('data')}>Open Data</button>
                        </p>
                    )}
                </>
            )}
        </div>
    )
}

export default BCReports
