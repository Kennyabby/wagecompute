import { useCallback, useContext, useEffect, useState } from 'react'
import { Button, Dialog, Loading, Notice } from '../Shared/ui/kit'
import ContextProvider from '../../Resources/ContextProvider'
import { useBCAccess } from './bcAccess'
import BCDataTable from './BCDataTable'
import BCPreparing, { BCUpdating, usePreparingRetry } from './BCPreparing'
import { companyInfoFrom, dateRangeFrom, exportTable } from './bcExport'
import { mergeWhere, whereFromFilters } from '../../utils/exportAddress'
import { formatValue } from './bcFormat'

/**
 * The breakdown behind one figure of a report: the ledger or value entries
 * that add up to it, with totals and Excel and PDF export.
 *
 * `target` is { column, row, caption }: the column definition and row that
 * were clicked, and a short description of the row for the heading.
 */
// What one row of a breakdown is called, by kind.
const unitOf = (kind, count) => {
    if (kind === 'values') return count === 1 ? 'value entry' : 'value entries'
    if (kind === 'entries') return count === 1 ? 'ledger entry' : 'ledger entries'
    return count === 1 ? 'line' : 'lines'
}

const BCDrillModal = ({ api, report, target, filters, where, onClose }) => {
    const context = useContext(ContextProvider)
    const { setAlert, setAlertState, setAlertTimeout } = context
    const [breakdown, setBreakdown] = useState(null)
    const [error, setError] = useState('')
    const [exporting, setExporting] = useState('')
    // What the table is showing after its column filters: exports use this,
    // so a file always matches the screen.
    const [view, setView] = useState(null)
    const onView = useCallback((next) => setView(next), [])
    const { preparing, updating, awaitData } = usePreparingRetry()

    const { column, row, caption } = target
    const heading = `${column.label}${caption ? `: ${caption}` : ''}`
    const figure = formatValue(row[column.key], column.type)

    useEffect(() => {
        setBreakdown(null)
        setView(null)
        setError('')
        awaitData(() => api.drillReport(report.key, report.params, { column: column.key, row: row._key || {} }), (fresh) => setBreakdown(fresh.breakdown))
            .then((response) => setBreakdown(response.breakdown))
            .catch((failure) => setError(failure.message))
    }, [api, awaitData, report.key, report.params, column.key, row])


    const runExport = async (kind) => {
        setExporting(kind)
        try {
            await exportTable({
                kind,
                title: `${report.title} - ${heading} (Business Central)`,
                columns: view?.columns || breakdown.columns,
                rows: view?.rows || breakdown.rows,
                totals: view?.totals || breakdown.totals,
                dateRange: dateRangeFrom(report.params),
                filters: {
                    ...filters,
                    'Figure in report': figure,
                    ...Object.fromEntries(Object.entries(view?.filters || {}).map(([label, value]) => [`Filtered by ${label}`, value])),
                },
                companyInfo: companyInfoFrom(context),
                where: mergeWhere(where, whereFromFilters(view?.filters)),
            })
        } catch (failure) {
            setAlertState('error')
            setAlert('The export could not be created. Please try again.')
            setAlertTimeout(5000)
        } finally {
            setExporting('')
        }
    }

    const hasRows = breakdown?.rows.length > 0
    const canExport = useBCAccess().can('reports.export') && hasRows && (!view || view.rows.length > 0)
    const exportHint = view?.filtered ? 'Exports the filtered rows and their totals' : undefined
    return (
        <Dialog
            wide
            className='bc-dialog-wide'
            title={heading}
            onClose={onClose}
            footer={(
                <>
                    <Button className='ux-push' onClick={onClose}>Close</Button>
                    <Button disabled={!canExport || !!exporting} title={exportHint} onClick={() => runExport('excel')}>{exporting === 'excel' ? 'Exporting...' : 'Export to Excel'}</Button>
                    <Button disabled={!canExport || !!exporting} title={exportHint} onClick={() => runExport('pdf')}>{exporting === 'pdf' ? 'Preparing the PDF...' : 'Download as PDF'}</Button>
                </>
            )}
        >
            <p className='bc-muted'>
                {report.title}. Figure in the report: <strong>{figure}</strong>
                {breakdown ? `, made up of ${breakdown.meta.rowCount.toLocaleString()} ${unitOf(breakdown.kind, breakdown.meta.rowCount)}.` : '.'}
            </p>
            {error && <Notice tone='warn' title='The breakdown could not be loaded'>{error}</Notice>}
            <BCPreparing progress={preparing} />
            <BCUpdating since={updating} />
            {!breakdown && !error && !preparing && <Loading label='Loading the breakdown' />}
            {breakdown && (
                <>
                    {breakdown.meta.note && <Notice>{breakdown.meta.note}</Notice>}
                    {hasRows
                        ? <BCDataTable columns={breakdown.columns} rows={breakdown.rows} totals={breakdown.totals} filterable manageColumns onView={onView} />
                        : <p className='ux-empty'>No entries were found behind this figure.</p>}
                </>
            )}
        </Dialog>
    )
}

export default BCDrillModal
