import './Journals.css'
import { useState, useContext, useEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { IoArrowBack, IoAdd, IoAnalyticsOutline, IoArrowUndoOutline, IoChevronDown, IoChevronForward, IoCloudUploadOutline, IoCreateOutline, IoDocumentTextOutline, IoDownloadOutline, IoFunnelOutline, IoLibraryOutline, IoLinkOutline, IoOpenOutline, IoRefresh, IoTrashOutline } from 'react-icons/io5'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadPdfImage } from '../../utils/pdfLogo'
import { drawHeading, fileName, GREEN, numberPages, printedOn, tableLook, TINT } from '../../utils/pdfStyle'
import { generateExcel } from '../../utils/exportUtils'
import { exportGlToExcel, exportGlToPDF } from '../../utils/glExport'
import { letterheadFor } from '../../utils/exportAddress'
import * as XLSX from 'xlsx'
import { getAppCache, setAppCache } from '../../Resources/offlineDb'
import { generateOperationId, checkPostingOperationStatus, usePostingOperationProgress } from '../../Resources/postingOperations'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, Pager, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading } from '../Shared/lists/sorting'
import { twoDp } from '../../Resources/twoDp'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { fitsIndustry } from '../Shared/industryFit'
import { CostLinePicker, useCostLines } from '../Shared/costLines'
import { GL_SOURCE_ROUTE_MAP, glSourceParams } from '../Shared/glSource'
import { usePrefill } from '../Shared/Guide/prefill'
import { EXPECTED_DEPRECIATION, EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { useStaffDebt } from '../Shared/staffDebt'
import { VAT_SHORT } from '../../Resources/vatRules'
import { VatSelect, costSection, useVat } from '../Shared/vat'
import VatReturn from './VatReturn'
import './JournalsPage.css'

const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100

const JOURNAL_IMPORT_HEADERS = ['Posting Group', 'Posting Date', 'Reference', 'Notes', 'Account Code', 'Debit', 'Credit']
// Added to the template in a workspace with cost lines: names or codes, a semicolon between two.
const COST_LINES_HEADER = 'Cost Lines'

const ACCOUNTING_UI_CACHE_VERSION = 6
const buildJournalCacheScope = (fromDate, toDate, filters = {}) => ({
    fromDate: String(fromDate || ''),
    toDate: String(toDate || ''),
    filters: filters || {},
})

const isJournalCacheForScope = (cachedData, fromDate, toDate) => {
    if (!cachedData?.balances) return false
    const cachedFrom = cachedData.fromDate || cachedData.cacheScope?.fromDate || cachedData.meta?.fromDate
    const cachedTo = cachedData.toDate || cachedData.cacheScope?.toDate || cachedData.meta?.toDate
    return String(cachedFrom || '') === String(fromDate || '') && String(cachedTo || '') === String(toDate || '')
}

const buildJournalCachePayload = ({ fromDate, toDate, balances = {}, reports = {}, rawLedger = {}, meta = {}, includeRawLedger = false }) => ({
    fromDate,
    toDate,
    cacheScope: buildJournalCacheScope(fromDate, toDate),
    balances,
    reports,
    rawLedger: includeRawLedger ? rawLedger : {},
    meta,
})

const Journals = () => {
    const { on: staffDebt } = useStaffDebt()
    const expected = useExpectedCosts()
    const {
        server, fetchServer, company, companyRecord, centralCompany,
        setAlertState, setAlert, setAlertTimeout,
        chartOfAccounts, getChartOfAccounts, storePath,
        employees, profiles, enabledModules, allowBacklogs, getSessionStart,
    } = useContext(ContextProvider)
    const { on: vatOn } = useVat()
    const fit = fitsIndustry(centralCompany, enabledModules)
    const [stays, lets] = [fit.part('link:accommodations'), fit.part('link:rentals')]

    useEffect(() => {
        storePath('journals')
        document.title = 'Accounting > Journals | Enterprise Compute Central'
    }, [storePath])

    const [payrollGap, setPayrollGap] = useState(null)

    // /reports opens this page too, so it starts on the reports there.
    const location = useLocation()
    const [activeTab, setActiveTab] = useKept('tab', location.pathname.startsWith('/reports') ? 'REPORTS' : 'COA') // 'COA', 'JOURNALS', or 'REPORTS'
    
    // COA State, coaData is the context chartOfAccounts (always fresh via SSE + cache)
    const coaData = useMemo(() => chartOfAccounts || [], [chartOfAccounts])
    const [searchTerm, setSearchTerm]   = useKept('coaSearch', '')
    const [filterCategory, setFilterCategory] = useKept('coaCategory', 'All')
    const [filterType, setFilterType]   = useKept('coaType', 'All')
    const [sortConfig, setSortConfig] = useKept('coaSort', { key: 'g/l code', direction: 'asc' })
    const [collapsedHeaders, setCollapsedHeaders] = useState(new Set())
    
    // Date Filters
    const formatDateInput = (value) => {
        const date = value instanceof Date ? value : new Date(value)
        if (Number.isNaN(date.getTime())) return ''
        const year = date.getFullYear()
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const day = String(date.getDate()).padStart(2, '0')
        return `${year}-${month}-${day}`
    }

    const [fromDate, setFromDate] = useKept('from', formatDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
    const [toDate, setToDate] = useKept('to', formatDateInput(new Date()))
    const [draftFromDate, setDraftFromDate] = useKept('draftFrom', formatDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
    const [draftToDate, setDraftToDate] = useKept('draftTo', formatDateInput(new Date()))

    const setDatePreset = (preset) => {
        const now = new Date();
        let from, to;
        to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (preset === 'MTD') {
            from = new Date(now.getFullYear(), now.getMonth(), 1);
        } else if (preset === 'YTD') {
            from = new Date(now.getFullYear(), 0, 1);
        } else if (preset === 'QTR') {
            const q = Math.floor(now.getMonth() / 3);
            from = new Date(now.getFullYear(), q * 3, 1);
        } else if (preset === '30D') {
            from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
        } else {
            from = new Date(now.getFullYear(), now.getMonth(), 1);
        }
        const f = formatDateInput(from);
        const t = formatDateInput(to);
        setDraftFromDate(f);
        setDraftToDate(t);
        setFromDate(f);
        setToDate(t);
        return { from: f, to: t };
    }

    const applyAccountingDateRange = () => {
        if (!draftFromDate || !draftToDate) return;
        setFromDate(draftFromDate);
        setToDate(draftToDate);
    }

    const toggleHeader = (glCode) => {
        setCollapsedHeaders(prev => {
            const next = new Set(prev);
            if (next.has(glCode)) next.delete(glCode);
            else next.add(glCode);
            return next;
        });
    };

    const [isLoading, setIsLoading]         = useState(false)
    const [isBalancesLoading, setIsBalancesLoading] = useState(false)
    const [isSaving, setIsSaving]           = useState(false)
    const [balances, setBalances]           = useState({})   // { '11010': { debit, credit } }
    const [rawLedger, setRawLedger]         = useState({})   // { '11010': [ { date, desc, debit, credit, source } ] }
    const [reportData, setReportData]       = useState({
        trialBalance: { rows: [], totals: { debit: 0, credit: 0, openingBalance: 0, net: 0 } },
        profitLoss: {
            revenue: [],
            costOfSales: [],
            expenses: [],
            totals: { revenue: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netIncome: 0 }
        },
        balanceSheet: {
            assets: [],
            liabilities: [],
            equity: [],
            totals: { assets: 0, liabilities: 0, equity: 0, liabilitiesAndEquity: 0 }
        }
    })
    const [reportRangeKey, setReportRangeKey] = useState('')
    const [accountingSnapshotMeta, setAccountingSnapshotMeta] = useState(null)

    // Drill-down modal
    // Kept with the page's place, so Back from a record opened out of the
    // drill-down finds the same account's lines open again.
    const [drillDown, setDrillDown] = useKept('drill', null) // { glCode, accountName, side: 'debit'|'credit'|'net' }

    // Init progress dialog
    const [initProgress, setInitProgress] = useState(null) // null = hidden | { steps: [], done: false }

    const [showCOAModal, setShowCOAModal]     = useState(false)
    const [showJournalModal, setShowJournalModal] = useState(false)
    const [showMappingsModal, setShowMappingsModal] = useState(false)
    const [imbalanceAnalysis, setImbalanceAnalysis] = useState(null)
    const [reportType, setReportType] = useKept('report', 'PL'); // 'PL' | 'TB' | 'BS'
    const [accountingMappings, setAccountingMappings] = useState(null)
    const [isMappingsLoading, setIsMappingsLoading] = useState(false)
    const [isMappingsSaving, setIsMappingsSaving] = useState(false)
    const [isDrillDownLoading, setIsDrillDownLoading] = useState(false)
    const balanceRequestRef = useRef(0)
    // Kept apart from the alert, so a failed load shows where the list would be.
    const [coaFailed, setCoaFailed] = useState(false)
    const [balancesFailed, setBalancesFailed] = useState('')
    const [glFailed, setGlFailed] = useState('')
    // A delete waits here while the ledger is asked whether the account was used.
    const [deleteAsk, setDeleteAsk] = useState(null)
    const [reverseAsk, setReverseAsk] = useState(null)

    // Closing balances UI/state
    const [lastClosing, setLastClosing] = useState(null)
    const [lastClosingDetails, setLastClosingDetails] = useState(null)
    const [monthlyClosings, setMonthlyClosings] = useState([])
    const [pendingClosings, setPendingClosings] = useState([])
    const [auditEntries, setAuditEntries] = useState([])
    const [showClosingDetailsModal, setShowClosingDetailsModal] = useState(false)
    const [showClosingsModal, setShowClosingsModal] = useState(false)
    const [showPendingModal, setShowPendingModal] = useState(false)
    const [showAuditModal, setShowAuditModal] = useState(false)
    const [isClosingLoading, setIsClosingLoading] = useState(false)
    const [isClosingAction, setIsClosingAction] = useState(false)
    const [closingToolbarOpen, setClosingToolbarOpen] = useKept('tools', false)

    const loadLastClosing = async () => {
        if (!company) return
        setIsClosingLoading(true)
        try {
            const resp = await fetchServer('GET', { beforeDate: fromDate }, 'accounting/last-closing', server)
            if (resp && resp.ok) {
                setLastClosing(resp.closing || null)
            }
        } catch (e) {
            console.error('Error loading last closing', e)
        } finally {
            setIsClosingLoading(false)
        }
    }

    const handleViewClosing = async () => {
        if (!lastClosing) return;
        setIsClosingLoading(true);
        try {
            const resp = await fetchServer('GET', { from: lastClosing.closingDate, to: lastClosing.closingDate }, 'accounting/closings', server);
            if (resp && resp.ok) {
                setLastClosingDetails((resp.closings && resp.closings[0]) || lastClosing);
                setShowClosingDetailsModal(true);
            } else {
                setAlertState('error'); setAlert(resp?.mess || 'Failed to load closing'); setAlertTimeout(3000);
            }
        } catch (e) {
            console.error('view closing failed', e);
        } finally {
            setIsClosingLoading(false);
        }
    }

    const loadMonthlyClosings = async () => {
        if (!company) return []
        setIsClosingLoading(true)
        try {
            const closingEnd = monthEndFor(toDate)
            const resp = await fetchServer('GET', { to: closingEnd }, 'accounting/closings', server)
            const rows = resp?.ok ? (resp.closings || []) : []
            setMonthlyClosings(rows)
            return rows
        } catch (e) {
            console.error('load monthly closings failed', e)
            setAlertState('error')
            setAlert(e.message || 'Failed to load monthly closings')
            setAlertTimeout(4000)
            return []
        } finally {
            setIsClosingLoading(false)
        }
    }

    const handleOpenClosingsModal = async () => {
        await loadMonthlyClosings()
        setShowClosingsModal(true)
    }

    const loadPendingClosings = async () => {
        if (!company) return;
        setIsClosingLoading(true);
        try {
            const resp = await fetchServer('GET', {}, 'accounting/pending-closings', server);
            if (resp && resp.ok) setPendingClosings(resp.pending || []);
        } catch (e) {
            console.error('load pending closings failed', e);
        } finally {
            setIsClosingLoading(false);
        }
    }

    const handleOpenPendingModal = async () => {
        await loadPendingClosings();
        setShowPendingModal(true);
    }

    const handleViewAudit = async (closingDate) => {
        if (!closingDate) return;
        setIsClosingLoading(true);
        try {
            const resp = await fetchServer('GET', { closingDate }, 'accounting/closing-audit', server);
            if (resp && resp.ok) setAuditEntries(resp.audit || []);
            setShowAuditModal(true);
        } catch (e) {
            console.error('load audit failed', e);
        } finally {
            setIsClosingLoading(false);
        }
    }

    const handleProcessPendingItem = async (closingDate, adminOverride = false) => {
        if (!closingDate) return;
        setIsClosingAction(true);
        try {
            // enqueue recompute for that single closingDate and trigger processing
            await fetchServer('POST', { events: [], enqueue: true }, 'accounting/detect-affected-closings', server).catch(() => {});
            // Directly call recompute for that date
            const resp = await fetchServer('POST', {}, `accounting/closing/${closingDate}/recompute`, server);
            if (resp && resp.ok) {
                setAlertState('success'); setAlert('Recompute requested for ' + closingDate); setAlertTimeout(3000);
                await loadPendingClosings();
            } else {
                setAlertState('error'); setAlert(resp?.mess || 'Failed to request recompute'); setAlertTimeout(4000);
            }
        } catch (e) {
            console.error('process pending item failed', e);
            setAlertState('error'); setAlert(e.message || 'Failed to request recompute'); setAlertTimeout(4000);
        } finally {
            setIsClosingAction(false);
        }
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (company) loadLastClosing()
        // loadLastClosing is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, fromDate])

    const monthEndFor = (dateStr) => {
        const [year, month] = String(dateStr || formatDateInput(new Date())).split('-').map(Number)
        const last = new Date(year, month, 0)
        return formatDateInput(last)
    }


    const handleBuildMissingMonthlyClosings = async (includeRawLedger = false) => {
        if (!company || !companyRecord) return
        const closingEnd = monthEndFor(toDate)
        setIsClosingAction(true)
        try {
            const resp = await fetchServer('POST', {
                toDate: closingEnd,
                includeRawLedger,
                status: 'draft',
            }, 'accounting/compute-closings-range', server)
            if (resp && resp.ok) {
                setAlertState('success')
                setAlert(`Monthly closings ${includeRawLedger ? 'with ledger snapshots ' : ''}built through ${closingEnd}. ${resp.persistedCount || 0} month(s) saved. Refreshing balances now.`)
                setAlertTimeout(4000)
                await loadLastClosing()
                await loadMonthlyClosings()
                await hydrateFullAccountingSnapshot(true)
            } else {
                const failed = (resp?.results || []).filter((row) => !row.ok)
                const failedPreview = failed.slice(0, 3).map((row) => `${row.date}: ${row.error || 'failed'}`).join(' | ')
                setAlertState('error')
                setAlert(failedPreview || resp?.mess || 'Failed to build monthly closings')
                setAlertTimeout(8000)
                await loadMonthlyClosings()
            }
        } catch (e) {
            console.error('build missing monthly closings failed', e)
            setAlertState('error')
            setAlert(e.message || 'Failed to build monthly closings')
            setAlertTimeout(5000)
        } finally {
            setIsClosingAction(false)
        }
    }

    const handleSetClosingStatus = async (status, closingDate = lastClosing?.closingDate) => {
        if (!closingDate) return
        setIsClosingAction(true)
        try {
            const resp = await fetchServer('POST', { status }, `accounting/closing/${closingDate}/status`, server)
            if (resp && resp.ok) {
                if (closingDate === lastClosing?.closingDate) setLastClosing(resp.closing || null)
                setMonthlyClosings((prev) => prev.map((row) => row.closingDate === closingDate ? (resp.closing || row) : row))
                setAlertState('success')
                setAlert(resp.mess || 'Status updated')
                setAlertTimeout(3000)
                setPayrollGap(null)
            } else if (resp?.code === 'PAYROLL_NOT_IN_ACCOUNTS') {
                // Stays on the page with the way to put it right. An alert
                // would be gone before it was read.
                setPayrollGap({ text: resp.mess, period: resp.period || '' })
            } else {
                setAlertState('error')
                setAlert(resp?.mess || 'Failed to update status')
                setAlertTimeout(4000)
            }
        } catch (e) {
            console.error('set status failed', e)
            setAlertState('error')
            setAlert(e.message || 'Failed to update status')
            setAlertTimeout(4000)
        } finally {
            setIsClosingAction(false)
        }
    }

    const handleRecomputeClosing = async (closingDate = lastClosing?.closingDate, includeRawLedger = false) => {
        if (!closingDate) return
        setIsClosingAction(true)
        try {
            const resp = await fetchServer('POST', { includeRawLedger }, `accounting/closing/${closingDate}/recompute`, server)
            if (resp && resp.ok) {
                if (closingDate === lastClosing?.closingDate) setLastClosing(resp.closing || null)
                setMonthlyClosings((prev) => prev.map((row) => row.closingDate === closingDate ? (resp.closing || row) : row))
                loadBalances(true)
                setAlertState('success')
                setAlert(resp.mess || 'Closing recomputed')
                setAlertTimeout(3000)
            } else {
                setAlertState('error')
                setAlert(resp?.mess || 'Failed to recompute closing')
                setAlertTimeout(4000)
            }
        } catch (e) {
            console.error('recompute failed', e)
            setAlertState('error')
            setAlert(e.message || 'Failed to recompute closing')
            setAlertTimeout(4000)
        } finally {
            setIsClosingAction(false)
        }
    }

    const handleDetectAffectedClosings = async () => {
        if (!company) return;
        setIsClosingAction(true);
        try {
            const events = [];
            if (drillDown && drillDown.glCode && rawLedger[drillDown.glCode]) {
                rawLedger[drillDown.glCode].forEach(row => {
                    events.push({ collection: row.source || 'GeneralLedgerEntries', op: 'update', data: { postingDate: row.date || row.postingDate || row.createdAt, ...row } });
                });
            }

            const resp = await fetchServer('POST', { events, enqueue: true }, 'accounting/detect-affected-closings', server);
            if (resp && resp.ok) {
                setAlertState('success');
                setAlert(resp.mess || `Detected ${resp.affected?.length || 0} affected closings`);
                setAlertTimeout(3000);
                await loadPendingClosings();
            } else {
                setAlertState('error'); setAlert(resp?.mess || 'Failed to detect affected closings'); setAlertTimeout(4000);
            }
        } catch (e) {
            console.error('detect affected closings failed', e);
            setAlertState('error'); setAlert(e.message || 'Failed to detect affected closings'); setAlertTimeout(4000);
        } finally {
            setIsClosingAction(false);
        }
    }

    const handleTriggerPendingRecomputes = async (adminOverride = false) => {
        if (!company) return;
        setIsClosingAction(true);
        try {
            const resp = await fetchServer('POST', { adminOverride: !!adminOverride, includeRawLedger: false }, 'accounting/trigger-pending-closing-recomputes', server);
            if (resp && resp.ok) {
                setAlertState('success'); setAlert(resp.mess || 'Triggered pending recomputes'); setAlertTimeout(3000);
            } else {
                setAlertState('error'); setAlert(resp?.mess || 'Failed to trigger recomputes'); setAlertTimeout(4000);
            }
        } catch (e) {
            console.error('trigger pending recomputes failed', e);
            setAlertState('error'); setAlert(e.message || 'Failed to trigger recomputes'); setAlertTimeout(4000);
        } finally {
            setIsClosingAction(false);
        }
    }

    // One-click historical backlog: posts a real GeneralLedgerEntries record
    // for every existing Purchase/Inventory/Assets/BusinessPartners document
    // that doesn't already have one, safe to re-run (server-side dedup
    // skips anything already posted), so this can also be used later to pick
    // up any gap after new historical data is imported.
    //
    // The server responds immediately with an operationId and keeps running
    // in the background, progress comes from the PostingOperations SSE feed
    // (usePostingOperationProgress below), and the operationId is persisted
    // to localStorage so reloading this page mid-run reattaches to the same
    // operation instead of losing all visibility (or, worse, tempting a
    // second concurrent run).
    const glBacklogStorageKey = `wc-gl-backlog-op-${company || ''}`;
    const [glBacklogOperationId, setGlBacklogOperationId] = useState(() => {
        try { return window.localStorage.getItem(glBacklogStorageKey) || null; } catch (e) { return null; }
    });
    const glBacklogOperation = usePostingOperationProgress(glBacklogOperationId);
    // usePostingOperationProgress only ever updates from a live SSE event.
    // Right after a page reload it starts back at null and stays that way
    // until the next document-processed broadcast, which for a large run can
    // be a real, visible gap ("connecting…" for no good reason when the
    // actual progress was known all along). Seeded from the one-off status
    // check below and used as a fallback wherever glBacklogOperation itself
    // is still null; once the first live event arrives, glBacklogOperation
    // takes over and this is never read again for that run.
    const [glBacklogSeed, setGlBacklogSeed] = useState(null);
    const glBacklogDisplay = glBacklogOperation || glBacklogSeed;

    // Generic in-app confirm modal, window.confirm doesn't reliably work in
    // Electron's renderer (confirmed, same class of issue as window.prompt
    // elsewhere in this app), so anything here that used to gate a real
    // action behind it needs a real modal instead. { message, onConfirm } | null.
    const [confirmModal, setConfirmModal] = useState(null)

    // A run this browser does not know about: started on another computer,
    // or before the browser's own note of it was lost (clearing site data or
    // reinstalling the desktop app does that). The server is asked, and the
    // run is shown like any other, so it can be stopped or force stopped.
    useEffect(() => {
        if (glBacklogOperationId || !server || !company) return;
        let active = true;
        fetchServer('POST', {}, 'accounting/postingOperations/active', server).then((resp) => {
            if (!active || !resp?.ok || !resp.operation?._id) return;
            try { window.localStorage.setItem(glBacklogStorageKey, resp.operation._id); } catch (e) {}
            setGlBacklogSeed(resp.operation);
            setGlBacklogOperationId(resp.operation._id);
        }).catch(() => {});
        return () => { active = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server, company]);

    useEffect(() => {
        if (!glBacklogOperationId || !server) return;
        // Reattach: fetch the current state immediately on mount/reload
        // instead of waiting for the next SSE event, since the run may have
        // finished (or failed) while this tab was closed, or simply be
        // sitting between two documents right now with nothing new to
        // broadcast for a moment.
        checkPostingOperationStatus(glBacklogOperationId, server).then((status) => {
            // A run that has already ended needs no panel. Leaving it up showed
            // a finished run as if it could still be stopped.
            if (!status || status.status === 'unknown' || status.status !== 'in-progress') {
                try { window.localStorage.removeItem(glBacklogStorageKey); } catch (e) {}
                setGlBacklogOperationId(null);
                return;
            }
            setGlBacklogSeed(status);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server]);

    const handleCancelBacklog = async () => {
        if (!glBacklogOperationId) return;
        try {
            const resp = await fetchServer('POST', {}, `accounting/postingOperations/${glBacklogOperationId}/cancel`, server);
            setAlertState(resp?.ok ? 'info' : 'error');
            setAlert(resp?.mess || (resp?.ok ? 'Stopping after the current record finishes…' : 'Failed to stop the run'));
            setAlertTimeout(5000);
        } catch (e) {
            setAlertState('error'); setAlert(e.message || 'Failed to stop the run'); setAlertTimeout(4000);
        }
    }

    // Force Stop: for when a graceful Stop is taking too long (a slow record,
    // a slow machine, a big backlog) and the user wants their controls back
    // right now rather than keep waiting. This can't safely abort whatever
    // record is actually mid-write server-side (see forceReleasePostingOperation's
    // own comment, that's deliberate, not a limitation of this button), but it
    // does immediately let go of this operationId on the frontend, which is
    // what's actually keeping the buttons disabled and the progress panel up.
    // So the run controls are free again at once, and a fresh run can be
    // started right away if wanted.
    // Asked for first, since it lets go of a run without waiting for it.
    const confirmForceStopBacklog = () => setConfirmModal({
        title: 'Force stop',
        message: 'This releases the run at once so a fresh one can be started. Whatever record is being posted at this moment still finishes safely. Everything posted so far stays posted, and a new run skips what is already there.',
        onConfirm: handleForceStopBacklog,
    })

    const handleForceStopBacklog = async () => {
        if (!glBacklogOperationId) return;
        const operationId = glBacklogOperationId;
        try {
            const resp = await fetchServer('POST', { force: true }, `accounting/postingOperations/${operationId}/cancel`, server);
            setAlertState(resp?.ok ? 'info' : 'error');
            setAlert(resp?.mess || (resp?.ok ? 'Stopped.' : 'Failed to force-stop the run'));
            setAlertTimeout(5000);
        } catch (e) {
            setAlertState('error'); setAlert(e.message || 'Failed to force-stop the run'); setAlertTimeout(4000);
        } finally {
            try { window.localStorage.removeItem(glBacklogStorageKey); } catch (e) {}
            setGlBacklogOperationId(null);
            setGlBacklogSeed(null);
        }
    }

    useEffect(() => {
        if (!glBacklogOperation || glBacklogOperation.status === 'in-progress') return;
        // Finished (completed, cancelled, or failed), surface a final
        // summary and clear the reattach pointer so a fresh run starts clean
        // next time.
        const statusLabel = glBacklogOperation.status === 'completed' ? 'completed'
            : glBacklogOperation.status === 'cancelled' ? 'stopped'
            : 'failed';
        setAlertState(glBacklogOperation.status === 'completed' ? 'success' : glBacklogOperation.status === 'cancelled' ? 'info' : 'error');
        setAlert(`Backlog ${statusLabel}: ${glBacklogOperation.posted || 0} posted, ${glBacklogOperation.alreadyPresent || 0} already present, ${glBacklogOperation.skipped || 0} skipped${glBacklogOperation.errors?.length ? `, ${glBacklogOperation.errors.length} errors` : ''}.`);
        setAlertTimeout(8000);
        try { window.localStorage.removeItem(glBacklogStorageKey); } catch (e) {}
        setGlBacklogOperationId(null);
        setGlBacklogSeed(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [glBacklogOperation?.status]);

    // The actual "start the backlog run" call, shared by both entry points
    // below (the general Populate GL Backlog button, and the desktop-only
    // Migrate Old Data button). Only the confirmation message differs;
    // everything after that is the exact same server call and progress
    // tracking either way.
    const runGeneralLedgerBacklog = async () => {
        const operationId = generateOperationId();
        try {
            const resp = await fetchServer('POST', { operationId }, 'accounting/populateGeneralLedgerBacklog', server);
            if (resp && resp.ok) {
                try { window.localStorage.setItem(glBacklogStorageKey, resp.operationId || operationId); } catch (e) {}
                setGlBacklogOperationId(resp.operationId || operationId);
                setAlertState('success'); setAlert(`Backlog run started. ${resp.total || 0} records to process.`); setAlertTimeout(4000);
            } else if (resp?.alreadyRunning && resp.operationId) {
                // Another run is going. Show it instead of leaving the user
                // with a refusal and nothing to stop.
                try { window.localStorage.setItem(glBacklogStorageKey, resp.operationId); } catch (e) {}
                setGlBacklogOperationId(resp.operationId);
                checkPostingOperationStatus(resp.operationId, server).then((status) => { if (status) setGlBacklogSeed(status); });
                setAlertState('info'); setAlert(resp.mess); setAlertTimeout(7000);
            } else {
                setAlertState('error'); setAlert(resp?.mess || 'Failed to start General Ledger backlog'); setAlertTimeout(4000);
            }
        } catch (e) {
            console.error('populate GL backlog failed', e);
            setAlertState('error'); setAlert(e.message || 'Failed to start General Ledger backlog'); setAlertTimeout(4000);
        }
    }

    const handlePopulateGeneralLedgerBacklog = () => {
        if (!company) return;
        setConfirmModal({
            title: 'Populate GL backlog',
            message: "This posts real General Ledger entries for all historical Purchase, Inventory, Asset, and Business Partner records that don't have one yet. It can take a while for a tenant with a lot of history. Continue?",
            onConfirm: runGeneralLedgerBacklog,
        })
    }

    // Desktop build only, see Settings > Accounting Migration. Same
    // underlying operation as above (populateGeneralLedgerBacklog now also
    // covers Orders, see that route's own comment), just framed for the
    // scenario it actually exists for: an old local install upgraded from a
    // pre-accounting version of the app, whose historical Orders/Purchase/
    // Inventory records never posted to the General Ledger at all.
    const handleMigrateOldDesktopData = () => {
        if (!company) return;
        setConfirmModal({
            title: 'Migrate old desktop data',
            message: "This scans every historical Sale, Purchase, and Inventory record on this computer and posts whatever hasn't been recorded in the General Ledger yet, fixing dashboard totals (like Sales Amount) that were missing anything from before this app's accounting engine existed. Safe to run more than once; already-posted records are left untouched. It can take a while. Continue?",
            onConfirm: runGeneralLedgerBacklog,
        })
    }

    const buildImbalanceSnapshot = (ledgerSource = rawLedger) => {
        const groups = {}; // { "source:id": { d: 0, c: 0, rows: [] } }
        const categoryTotals = { Asset: 0, Liability: 0, Equity: 0, Revenue: 0, Expense: 0 };
        
        Object.keys(ledgerSource).forEach(code => {
            const acc = flattenedAccounts.find(a => String(a['g/l code']) === String(code));
            const cat = acc?.category || 'Other';
            
            ledgerSource[code].forEach(row => {
                const gid = `${row.source}:${row.id || row.date}`;
                if (!groups[gid]) groups[gid] = { d: 0, c: 0, rows: [] };
                const amt = row._amt || 0;
                if (row._side === 'debit') {
                    groups[gid].d += amt;
                    if (categoryTotals[cat] !== undefined) categoryTotals[cat] += amt;
                } else {
                    groups[gid].c += amt;
                    if (categoryTotals[cat] !== undefined) categoryTotals[cat] -= amt;
                }
                groups[gid].rows.push({ ...row, code });
            });
        });

        const unbalanced = Object.entries(groups)
            .filter(([id, g]) => Math.abs(g.d - g.c) > 0.01)
            .map(([id, g]) => ({ id, ...g }));

        // Correct totals: Sum only leaf accounts to avoid double-counting headers
        const leafAccs = flattenedAccounts.filter(a => a.headerType === 'leaf');
        const totalD = leafAccs.reduce((s, a) => s + (a.debitBalance || 0), 0);
        const totalC = leafAccs.reduce((s, a) => s + (a.creditBalance || 0), 0);
        const openingGap = leafAccs.reduce((s, a) => s + (a.openingBalance || 0), 0);
        const periodGap = leafAccs.reduce((s, a) => s + (a.periodNetBalance || 0), 0);
        const closingGap = leafAccs.reduce((s, a) => s + (a.netBalance || 0), 0);
        const affectedAccounts = leafAccs
            .filter((account) => Math.abs(account.openingBalance || 0) > 0.01 || Math.abs(account.periodNetBalance || 0) > 0.01 || Math.abs(account.netBalance || 0) > 0.01)
            .map((account) => ({
                code: account['g/l code'],
                name: account.name,
                category: account.category,
                opening: account.openingBalance || 0,
                period: account.periodNetBalance || 0,
                closing: account.netBalance || 0,
                impact: Math.abs(account.netBalance || 0),
            }))
            .sort((a, b) => b.impact - a.impact)
            .slice(0, 15);

        return {
            totalD,
            totalC,
            difference: totalD - totalC,
            openingGap,
            periodGap,
            closingGap,
            unbalancedDocs: unbalanced,
            affectedAccounts,
            categoryTotals
        };
    };

    const hydrateFullAccountingSnapshot = async (forceRefresh = false, options = {}) => {
        if (!company || !companyRecord) return;
        const requestId = Date.now()
        balanceRequestRef.current = requestId
        const userId = companyRecord?.emailid || 'admin'
        const snapshotCacheKey = `journal-snapshot-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`
        const balanceOnlyCacheKey = `journal-balances-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`
        const includeRawLedger = options?.includeRawLedger === true
        const traceId = `journal-${activeTab}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const startedAt = Date.now()
        console.info('[JOURNALS] hydrate snapshot start', {
            traceId,
            activeTab,
            endpoint: activeTab === 'COA' && !includeRawLedger ? 'accounting/coa-balances' : 'getAccountingSummary',
            fromDate,
            toDate,
            forceRefresh,
            includeRawLedger,
        })

        if (!forceRefresh) {
            try {
                const cacheKey = activeTab === 'COA' ? balanceOnlyCacheKey : snapshotCacheKey
                const cached = await getAppCache(company, userId, cacheKey)
                const cachedData = cached?.data || cached || null
                if (isJournalCacheForScope(cachedData, fromDate, toDate)) {
                    setBalances(cachedData.balances || {})
                    setAccountingSnapshotMeta(cachedData.meta || null)
                    if (cachedData.reports) {
                        setReportData(cachedData.reports)
                        setReportRangeKey(`${fromDate}|${toDate}`)
                    }
                    if (activeTab !== 'COA') {
                        setRawLedger(cachedData.rawLedger || {})
                    }
                } else if (cachedData?.balances) {
                    console.info('[JOURNALS] ignored stale accounting cache', {
                        traceId,
                        requestedFrom: fromDate,
                        requestedTo: toDate,
                        cachedFrom: cachedData.fromDate || cachedData.cacheScope?.fromDate || cachedData.meta?.fromDate,
                        cachedTo: cachedData.toDate || cachedData.cacheScope?.toDate || cachedData.meta?.toDate,
                    })
                }
            } catch (cacheError) {
                console.error('Error reading journal cache:', cacheError)
            }
        }

        setIsBalancesLoading(true);

        const endpoint = activeTab === 'COA' && !includeRawLedger ? 'accounting/coa-balances' : 'getAccountingSummary'
        const resp = await fetchServer("POST", {
            fromDate,
            toDate,
            forceRefresh,
            includeRawLedger,
            traceId,
        }, endpoint, server);
        console.info('[JOURNALS] hydrate snapshot response', {
            traceId,
            durationMs: Date.now() - startedAt,
            ok: resp?.ok,
            error: resp?.err,
            balanceAccounts: Object.keys(resp?.balances || {}).length,
            rawLedgerAccounts: Object.keys(resp?.rawLedger || {}).length,
            hasReports: Boolean(resp?.reports && Object.keys(resp.reports || {}).length),
            serverTraceId: resp?.meta?.traceId,
        })

        if (resp.err || !resp.ok) {
            if (balanceRequestRef.current === requestId) {
                setIsBalancesLoading(false);
            }
            throw new Error(resp.mess || 'Failed to load accounting snapshot');
        }

        if (balanceRequestRef.current !== requestId) {
            return
        }
        const nextReports = resp.reports || {
            trialBalance: { rows: [], totals: { debit: 0, credit: 0, openingBalance: 0, net: 0 } },
            profitLoss: {
                revenue: [],
                costOfSales: [],
                expenses: [],
                totals: { revenue: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netIncome: 0 }
            },
            balanceSheet: {
                assets: [],
                liabilities: [],
                equity: [],
                totals: { assets: 0, liabilities: 0, equity: 0, liabilitiesAndEquity: 0 }
            }
        }
        setIsBalancesLoading(false);
        setBalancesFailed('');
        setBalances(resp.balances || {});
        setAccountingSnapshotMeta(resp.meta || null);
        setReportData(nextReports);
        setReportRangeKey(`${fromDate}|${toDate}`);
        const cachePayload = buildJournalCachePayload({
            fromDate,
            toDate,
            balances: resp.balances || {},
            reports: nextReports,
            rawLedger: resp.rawLedger || {},
            meta: resp.meta || {},
            includeRawLedger: !(activeTab === 'COA' && !includeRawLedger),
        })
        if (activeTab === 'COA' && !includeRawLedger) {
            await setAppCache(company, userId, balanceOnlyCacheKey, cachePayload)
        } else {
            setRawLedger(resp.rawLedger || {});
            await setAppCache(company, userId, snapshotCacheKey, cachePayload)
        }
        return resp;
    }

    const analyzeImbalances = async () => {
        setIsBalancesLoading(true)
        try {
            const traceId = `journal-analyze-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
            const resp = await fetchServer('POST', {
                fromDate,
                toDate,
                traceId,
            }, 'accounting/analyze-imbalances', server)

            if (resp?.ok) {
                setImbalanceAnalysis({
                    ...(resp.summary || {}),
                    totalD: resp.summary?.totalD || 0,
                    totalC: resp.summary?.totalC || 0,
                    difference: resp.summary?.difference || 0,
                    openingGap: resp.summary?.openingGap || 0,
                    periodGap: resp.summary?.periodGap || 0,
                    closingGap: resp.summary?.closingGap || 0,
                    unbalancedDocs: resp.unbalancedDocs || [],
                    affectedAccounts: resp.affectedAccounts || [],
                    categoryTotals: resp.categoryTotals || {},
                    findings: resp.findings || [],
                    meta: resp.meta || {},
                })
                return
            }

            let ledgerSource = rawLedger
            if (!Object.keys(rawLedger || {}).length) {
                const snapshot = await hydrateFullAccountingSnapshot(false, { includeRawLedger: true })
                ledgerSource = snapshot.rawLedger || {}
            }
            setImbalanceAnalysis(buildImbalanceSnapshot(ledgerSource))
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to analyze imbalances')
            setAlertTimeout(4000)
        } finally {
            setIsBalancesLoading(false)
        }
    };

    const exportToPDF = async (kind = reportType) => {
        const isTrialBalance = kind === 'TB'
        const letterhead = await letterheadFor({}, {}, kind === 'PL' ? 'Profit and Loss Statement' : kind === 'BS' ? 'Balance Sheet' : 'Trial Balance');
        if (!letterhead) return;
        const doc = new jsPDF({ orientation: isTrialBalance ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
        const compName = companyRecord?.name || 'Enterprise Compute';
        const title = kind === 'PL'
            ? 'Profit and Loss Statement'
            : kind === 'BS'
                ? 'Balance Sheet'
                : 'Trial Balance';
        const fmt = (value) => Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const y = drawHeading(doc, {
            company: { ...letterhead, name: compName }, logo: await loadPdfImage(centralCompany?.logoUrl),
            title, lines: [kind === 'BS' ? `As at ${toDate}` : `${fromDate} to ${toDate}`, printedOn()],
        });
        const finish = (name) => {
            numberPages(doc, `${compName}, ${title}`);
            doc.save(`${fileName(`${name} ${compName} ${toDate}`)}.pdf`);
        };

        if (!isTrialBalance) {
            // kind: 'section' for a heading, 'sum' for a total, 'result' for the
            // figure the statement is read for.
            const rows = [];
            const section = (label, list = []) => { rows.push({ kind: 'section', cells: [label, '', ''] }); list.forEach((row) => rows.push({ cells: [row.code || '', row.name, fmt(row.amount)] })); };
            const sum = (label, amount, kind = 'sum') => rows.push({ kind, cells: ['', label, fmt(amount)] });
            if (kind === 'PL') {
                const { revenue, costOfSales, expenses, totals } = reportData.profitLoss;
                section('Revenue', revenue); sum('Total Revenue', totals.revenue);
                section('Cost of sales', costOfSales); sum('Total Cost of Sales', totals.costOfSales); if (expected.show) sum(`${EXPECTED_LABEL} in it`, expected.between(fromDate, toDate).sales);
                sum('Gross Profit', totals.grossProfit, 'result');
                section('Expenses', expenses); sum('Total Operating Expenses', totals.expenses); if (expected.assets) sum(EXPECTED_DEPRECIATION, expected.between(fromDate, toDate).depreciation);
                sum('Net Income / (Loss)', totals.netIncome, 'result');
            } else {
                const { assets, liabilities, equity, totals } = reportData.balanceSheet;
                section('Assets', assets); sum('Total Assets', totals.assets, 'result');
                section('Liabilities', liabilities); sum('Total Liabilities', totals.liabilities);
                section('Equity', equity); sum('Total Equity', totals.equity);
                sum('Total Liabilities + Equity', totals.liabilitiesAndEquity, 'result');
            }
            const look = tableLook({ numeric: [false, false, true] });
            autoTable(doc, {
                ...look,
                alternateRowStyles: {},
                head: [['G/L Code', 'Account', 'Amount']],
                body: rows.map((row) => row.cells),
                startY: y,
                columnStyles: { 0: { cellWidth: 26 }, 2: { cellWidth: 44 } },
                didParseCell: (data) => {
                    look.didParseCell(data);
                    const kind = data.section === 'body' ? rows[data.row.index].kind : '';
                    if (!kind) return;
                    data.cell.styles.fontStyle = 'bold';
                    if (kind === 'section') { data.cell.styles.textColor = GREEN; data.cell.styles.fontSize = 10; if (data.column.index === 0) data.cell.colSpan = 3; }
                    if (kind === 'sum') data.cell.styles.fillColor = TINT;
                    if (kind === 'result') { data.cell.styles.fillColor = GREEN; data.cell.styles.textColor = 255; data.cell.styles.fontSize = 9.5; }
                },
            });
            finish(kind === 'PL' ? 'Profit and Loss' : 'Balance Sheet');
            return;
        }

        const totals = reportData.trialBalance.totals || {};
        const figures = (row) => [row.openingBalance, row.debit, row.credit, row.periodNet, row.net].map(fmt);
        const body = [...reportData.trialBalance.rows.map((row) => [row.code || '', row.name || '', ...figures(row)]), ['', 'Totals', ...figures(totals)]];
        autoTable(doc, {
            ...tableLook({ numeric: [false, false, true, true, true, true, true], totals: 1, rows: body.length, fontSize: 8 }),
            head: [['G/L Code', 'Account Name', 'Opening', 'Debit', 'Credit', 'Period Net', 'Closing Net']],
            body,
            startY: y,
            columnStyles: { 0: { cellWidth: 24 } },
        });
        finish('Trial Balance');
    };

    const exportToExcel = (kind = reportType) => {
        const compInfo = { name: companyRecord?.name || 'Enterprise', logoUrl: centralCompany?.logoUrl || null };
        const dRange = { startDate: fromDate, endDate: toDate };
        const skipAutoTotals = { skipAutoTotals: true };

        if (kind === 'PL') {
            const { revenue, costOfSales, expenses, totals } = reportData.profitLoss;
            const data = [
                ...revenue.map((row) => ({ section: 'Revenue', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Revenue', code: '', name: 'Total Revenue', amount: totals.revenue },
                ...costOfSales.map((row) => ({ section: 'Cost of Sales', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Cost of Sales', code: '', name: 'Total Cost of Sales', amount: totals.costOfSales },
                ...(expected.show ? [{ section: 'Cost of Sales', code: '', name: `${EXPECTED_LABEL} in it`, amount: expected.between(fromDate, toDate).sales }] : []),
                { section: 'Summary', code: '', name: 'Gross Profit', amount: totals.grossProfit },
                ...expenses.map((row) => ({ section: 'Expenses', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Expenses', code: '', name: 'Total Operating Expenses', amount: totals.expenses },
                ...(expected.assets ? [{ section: 'Expenses', code: '', name: EXPECTED_DEPRECIATION, amount: expected.between(fromDate, toDate).depreciation }] : []),
                { section: 'Summary', code: '', name: 'Net Income / (Loss)', amount: totals.netIncome },
            ];
            return generateExcel(data, [
                { name: 'Section', reference: 'section' },
                { name: 'G/L Code', reference: 'code' },
                { name: 'Account Name', reference: 'name' },
                { name: 'Amount', reference: 'amount', numeric: true }
            ], compInfo, dRange, 'Profit and Loss Report', skipAutoTotals);
        }

        if (kind === 'BS') {
            const { assets, liabilities, equity, totals } = reportData.balanceSheet;
            const data = [
                ...assets.map((row) => ({ section: 'Assets', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Assets', code: '', name: 'Total Assets', amount: totals.assets },
                ...liabilities.map((row) => ({ section: 'Liabilities', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Liabilities', code: '', name: 'Total Liabilities', amount: totals.liabilities },
                ...equity.map((row) => ({ section: 'Equity', code: row.code, name: row.name, amount: row.amount })),
                { section: 'Equity', code: '', name: 'Total Equity', amount: totals.equity },
                { section: 'Summary', code: '', name: 'Total Liabilities + Equity', amount: totals.liabilitiesAndEquity },
            ];
            return generateExcel(data, [
                { name: 'Section', reference: 'section' },
                { name: 'G/L Code', reference: 'code' },
                { name: 'Account Name', reference: 'name' },
                { name: 'Amount', reference: 'amount', numeric: true }
            ], compInfo, dRange, 'Balance Sheet Report', skipAutoTotals);
        }

        const tbRows = [
            ...(reportData.trialBalance.rows || []).map((row) => ({
                code: row.code,
                name: row.name,
                openingBalance: row.openingBalance || 0,
                debit: row.debit || 0,
                credit: row.credit || 0,
                periodNet: row.periodNet || 0,
                net: row.net || 0,
            })),
            {
                code: '',
                name: 'TOTALS',
                openingBalance: reportData.trialBalance.totals?.openingBalance || 0,
                debit: reportData.trialBalance.totals?.debit || 0,
                credit: reportData.trialBalance.totals?.credit || 0,
                periodNet: reportData.trialBalance.totals?.periodNet || 0,
                net: reportData.trialBalance.totals?.net || 0,
            },
        ];

        return generateExcel(tbRows, [
            { name: 'G/L Code', reference: 'code' },
            { name: 'Account Name', reference: 'name' },
            { name: 'Opening Balance', reference: 'openingBalance', numeric: true },
            { name: 'Debit', reference: 'debit', numeric: true },
            { name: 'Credit', reference: 'credit', numeric: true },
            { name: 'Period Net Balance', reference: 'periodNet', numeric: true },
            { name: 'Closing Net Balance', reference: 'net', numeric: true }
        ], compInfo, dRange, 'Trial Balance Report', skipAutoTotals);
    };

    // COA Form State
    const [editAcc, setEditAcc] = useState(null)
    const [coaForm, setCoaForm] = useState({
        name: '',
        'g/l code': '',
        parentSectionId: '',
        category: 'Asset',
        type: 'Balance Sheet'
    })

    // Journals Form State, an array of independently-balanced postings.
    // One posting is the common case (looks identical to the old single-entry
    // form); "Add Another Posting" appends a second linked posting so the
    // whole submission becomes a batch (see createJournalBatch), reversible
    // together as a set.
    const emptyPosting = () => ({
        postingDate: new Date().toISOString().split('T')[0],
        reference: '',
        notes: '',
        lines: [
            { accountCode: '', accountName: '', debit: 0, credit: 0 },
            { accountCode: '', accountName: '', debit: 0, credit: 0 }
        ]
    })
    const [journalForm, setJournalForm] = useState({ postings: [emptyPosting()] })
    const [journalImportErrors, setJournalImportErrors] = useState(null)
    const [journalImporting, setJournalImporting] = useState(false)
    const costs = useCostLines()
    // A ledger export gets a Cost lines column only where the module is on.
    const tagged = (rows) => (costs.on ? rows.map((row) => ({ ...row, costLineWords: costs.words(row.costLines) || 'Not tagged' })) : rows)
    const journalImportFileRef = useRef(null)

    // General Ledger table state (Journals tab)
    const [glRows, setGlRows] = useState([])
    const [glTotalCount, setGlTotalCount] = useState(0)
    const [glLoading, setGlLoading] = useState(false)
    const [glExporting, setGlExporting] = useState(false)
    const [glPage, setGlPage] = useState(0)
    const [glPageSize, setGlPageSize] = useState(50)
    const [glJumpToPage, setGlJumpToPage] = useState('')
    const emptyGlFilters = {
        sourceCollection: '',
        accountCode: '',
        reversed: '',
        documentType: '',
        entryType: '',
        handlerId: '',
        reference: '',
        notes: '',
        documentNo: '',
        costLine: '',
    }
    const [glFilters, setGlFilters] = useState(emptyGlFilters)
    const [glTurn, setGlTurn] = useState(0)
    // Draft mirrors of the applied GL filters/date-range, every filter
    // input below is bound to these so editing them live-filters whatever
    // rows are already on screen (see displayedGlRows) without hitting the
    // server on every keystroke; Apply/Refresh commits them into
    // glFilters/fromDate/toDate, which is what actually triggers a fetch.
    const [draftGlFilters, setDraftGlFilters] = useState(emptyGlFilters)
    // A link from a report: the ledger, on that document and its day.
    const { asked: askedEntry, from: cameFrom, back: goBack } = useAskedFor('entry')
    const { asked: askedDay } = useAskedFor('day')
    useEffect(() => {
        if (!askedEntry || !company) return
        const day = /^\d{4}-\d{2}-\d{2}$/.test(askedDay) ? askedDay : ''
        const only = { ...emptyGlFilters, documentNo: askedEntry }
        setGlFilters(only); setDraftGlFilters(only)
        if (day) { setFromDate(day); setToDate(day); setDraftFromDate(day); setDraftToDate(day) }
        setActiveTab('JOURNALS')
        // The ledger may be open already, and then only this loads it again.
        setGlTurn((n) => n + 1)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedEntry, askedDay, company])
    const [glDetailRow, setGlDetailRow] = useKept('glRow', null)
    const [glFiltersOpen, setGlFiltersOpen] = useKept('glFiltersOpen', false)
    const [glReversing, setGlReversing] = useState(false)

    // Load COA via context (also refreshes SSE cache)
    const loadCOA = async () => {
        if (!company || !companyRecord) return;
        
        setIsLoading(true);
        try {
            await getChartOfAccounts(company)
            setCoaFailed(false)
        } catch (error) {
            console.error('Error loading COA:', error)
            setCoaFailed(true)
        } finally {
            setIsLoading(false)
        }
    }

    // Load when company/tab changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (company && activeTab === 'COA') {
            loadCOA()
        }
        // loadCOA is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, activeTab])

    // Reload balances whenever accounting views or dates change, force refresh to avoid stale stored summaries
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (company && ['COA', 'REPORTS'].includes(activeTab)) {
            if (activeTab === 'REPORTS' && reportRangeKey === `${fromDate}|${toDate}`) return
            // loadBalances(true)
            hydrateFullAccountingSnapshot(false, { includeRawLedger: false }).catch((error) => {
                console.error('Error loading accounting snapshot:', error)
                setBalancesFailed(error.message || 'Try again in a moment.')
            })

        }
        // reportRangeKey is only a guard against reloading a range already loaded;
        // the load sets it, so listing it would load twice.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, activeTab, fromDate, toDate])

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        const handleLiveAccountingUpdate = (event) => {
            const snapshot = event?.detail?.snapshot
            if (!snapshot || event?.detail?.company !== company) return
            if (String(snapshot.fromDate) !== String(fromDate) || String(snapshot.toDate) !== String(toDate)) return
            const scopedFilters = snapshot?.filters?.filters || snapshot?.filters || {}
            const hasScopedFilters = Object.keys(scopedFilters || {}).some((key) => (
                !['fromDate', 'toDate'].includes(key) &&
                scopedFilters[key] !== undefined &&
                scopedFilters[key] !== null &&
                scopedFilters[key] !== ''
            ))
            if (hasScopedFilters) return

            setBalances(snapshot.balances || {})
            setAccountingSnapshotMeta(snapshot.meta || null)
            if (snapshot.rawLedger && Object.keys(snapshot.rawLedger || {}).length) {
                setRawLedger(snapshot.rawLedger || {})
            }
            setReportData(snapshot.reports || {
                trialBalance: { rows: [], totals: { debit: 0, credit: 0, openingBalance: 0, net: 0 } },
                profitLoss: {
                    revenue: [],
                    costOfSales: [],
                    expenses: [],
                    totals: { revenue: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netIncome: 0 }
                },
                balanceSheet: {
                    assets: [],
                    liabilities: [],
                    equity: [],
                    totals: { assets: 0, liabilities: 0, equity: 0, liabilitiesAndEquity: 0 }
                }
            })
            setReportRangeKey(`${fromDate}|${toDate}`)
            setIsBalancesLoading(false)
        }

            window.addEventListener('wc:accounting-live-update', handleLiveAccountingUpdate)
        return () => window.removeEventListener('wc:accounting-live-update', handleLiveAccountingUpdate)
    }, [company, fromDate, toDate])

    const loadBalances = async (forceRefresh = false) => {
        if (!company || !companyRecord) return;
        const requestId = Date.now()
        balanceRequestRef.current = requestId
        const userId = companyRecord?.emailid || 'admin'
        const snapshotCacheKey = `journal-snapshot-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`
        const balanceOnlyCacheKey = `journal-balances-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`
        const traceId = `journal-load-${activeTab}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const startedAt = Date.now()
        console.info('[JOURNALS] load balances start', {
            traceId,
            activeTab,
            endpoint: activeTab === 'COA' ? 'accounting/coa-balances' : 'getAccountingSummary',
            fromDate,
            toDate,
            forceRefresh,
        })

        if (!forceRefresh) {
            try {
                const cacheKey = activeTab === 'COA' ? balanceOnlyCacheKey : snapshotCacheKey
                const cached = await getAppCache(company, userId, cacheKey)
                const cachedData = cached?.data || cached || null
                if (isJournalCacheForScope(cachedData, fromDate, toDate)) {
                    setBalances(cachedData.balances || {})
                    setAccountingSnapshotMeta(cachedData.meta || null)
                    if (cachedData.reports) {
                        setReportData(cachedData.reports)
                        setReportRangeKey(`${fromDate}|${toDate}`)
                    }
                    if (activeTab !== 'COA') {
                        setRawLedger(cachedData.rawLedger || {})
                    }
                } else if (cachedData?.balances) {
                    console.info('[JOURNALS] ignored stale accounting cache', {
                        traceId,
                        requestedFrom: fromDate,
                        requestedTo: toDate,
                        cachedFrom: cachedData.fromDate || cachedData.cacheScope?.fromDate || cachedData.meta?.fromDate,
                        cachedTo: cachedData.toDate || cachedData.cacheScope?.toDate || cachedData.meta?.toDate,
                    })
                }
            } catch (cacheError) {
                console.error('Error reading journal cache:', cacheError)
            }
        }

        setIsBalancesLoading(true);

        try {
            const endpoint = activeTab === 'COA' ? 'accounting/coa-balances' : 'getAccountingSummary'
            const payload = { fromDate, toDate, forceRefresh, includeRawLedger: false, traceId };
            const resp = await fetchServer("POST", payload, endpoint, server);
            console.info('[JOURNALS] load balances response', {
                traceId,
                durationMs: Date.now() - startedAt,
                ok: resp?.ok,
                error: resp?.err,
                balanceAccounts: Object.keys(resp?.balances || {}).length,
                rawLedgerAccounts: Object.keys(resp?.rawLedger || {}).length,
                hasReports: Boolean(resp?.reports && Object.keys(resp.reports || {}).length),
                serverTraceId: resp?.meta?.traceId,
            })

            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to load accounting snapshot');
            }

            if (balanceRequestRef.current !== requestId) {
                return
            }

            setBalances(resp.balances || {});
            setAccountingSnapshotMeta(resp.meta || null);
            const nextReports = resp.reports || {
                trialBalance: { rows: [], totals: { debit: 0, credit: 0, openingBalance: 0, net: 0 } },
                profitLoss: {
                    revenue: [],
                    costOfSales: [],
                    expenses: [],
                    totals: { revenue: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netIncome: 0 }
                },
                balanceSheet: {
                    assets: [],
                    liabilities: [],
                    equity: [],
                    totals: { assets: 0, liabilities: 0, equity: 0, liabilitiesAndEquity: 0 }
                }
            };
            setReportData(nextReports);
            setReportRangeKey(`${fromDate}|${toDate}`);
            const cachePayload = buildJournalCachePayload({
                fromDate,
                toDate,
                balances: resp.balances || {},
                reports: nextReports,
                rawLedger: resp.rawLedger || {},
                meta: resp.meta || {},
                includeRawLedger: activeTab !== 'COA',
            })
            if (activeTab === 'COA') {
                await setAppCache(company, userId, balanceOnlyCacheKey, cachePayload)
            } else {
                setRawLedger(resp.rawLedger || {});
                await setAppCache(company, userId, snapshotCacheKey, cachePayload)
            }
        } catch (e) {
            console.error('Error loading balances:', e);
            setAlertState('error')
            setAlert(e.message || 'Failed to load accounting balances')
            setAlertTimeout(4000)
        } finally {
            if (balanceRequestRef.current === requestId) {
                setIsBalancesLoading(false);
            }
        }
    }

    // Flatten COA data for table, include headers, sub-headers and leaf accounts
    const flattenedAccounts = useMemo(() => {
        let accounts = [];
        
        coaData.forEach(section => {
            // Add the main header (e.g. Assets 10001)
            accounts.push({
                ...section,
                headerType: 'header',
                parentSection: 'Root',
                parentSectionId: null
            });

            if (section.accounts && Array.isArray(section.accounts)) {
                section.accounts.forEach(acc => {
                    if (!acc['g/l code']) return;
                    accounts.push({
                        ...acc,
                        parentSection:   section.name,
                        parentSectionId: section._id,
                        category: acc.category || section.category || 'N/A',
                        type:     acc.type     || section.type     || 'N/A',
                        headerType: acc['header-type'] || 'leaf'
                    });
                });
            }
        });

        // Calculate balances including range aggregation for headers
        const results = accounts.map(acc => {
            const isRange = acc.headerType === 'header' || acc.headerType === 'sub-header';
            let opening = 0, debit = 0, credit = 0, periodNet = 0, net = 0;

            if (isRange) {
                const start = Number(acc['begin-code'] || acc['g/l code']);
                const end   = Number(acc['end-code']   || start);
                
                // Sum all leaf accounts in balances that fall in this range
                Object.keys(balances).forEach(code => {
                    const c = Number(code);
                    if (c >= start && c <= end) {
                        const bal = balances[code] || {};
                        if (bal.rollupDetail || bal.rolledUpTo) return;
                        opening += (bal.openingDebit || 0) - (bal.openingCredit || 0);
                        debit += bal.periodDebit ?? bal.debit ?? 0;
                        credit += bal.periodCredit ?? bal.credit ?? 0;
                        periodNet += bal.periodNet ?? ((bal.periodDebit || 0) - (bal.periodCredit || 0));
                        net += bal.net || 0;
                    }
                });
            } else {
                const glKey = String(acc['g/l code']);
                const bal   = balances[glKey] || {};
                opening = (bal.openingDebit || 0) - (bal.openingCredit || 0);
                debit  = bal.periodDebit ?? bal.debit ?? 0;
                credit = bal.periodCredit ?? bal.credit ?? 0;
                periodNet = bal.periodNet ?? (debit - credit);
                net = bal.net ?? (opening + debit - credit);
            }
            const balanceMeta = balances[String(acc['g/l code'])] || {};

            return {
                ...acc,
                rollupDetail: Boolean(balanceMeta.rollupDetail || balanceMeta.rolledUpTo),
                rollupParent: Boolean(balanceMeta.rollupParent),
                rollupParentCode: balanceMeta.rolledUpTo || null,
                rollupParentName: balanceMeta.rolledUpToName || '',
                openingBalance: opening,
                debitBalance:  debit,
                creditBalance: credit,
                periodNetBalance: periodNet,
                netBalance:    net
            };
        });

        // Apply filters
        let filtered = results.filter(acc => {
            const matchesSearch = acc.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                                  String(acc['g/l code'])?.includes(searchTerm);
            const matchesCategory = filterCategory === 'All' || acc.category === filterCategory;
            const matchesType     = filterType     === 'All' || acc.type     === filterType;
            return matchesSearch && matchesCategory && matchesType;
        });

        // Handle Expand/Collapse Logic
        // We hide rows if their parent header/sub-header is collapsed
        let visibleRows = [];
        filtered.forEach(acc => {
            // Find parent header/sub-header if it's a leaf or sub-header
            let isHidden = false;
            if (acc.headerType === 'leaf' || acc.headerType === 'sub-header') {
                // Check if any range parent is collapsed
                coaData.forEach(root => {
                    const start = Number(root['begin-code']);
                    const end = Number(root['end-code']);
                    const code = Number(acc['g/l code']);
                    if (code >= start && code <= end && code !== Number(root['g/l code'])) {
                        if (collapsedHeaders.has(root['g/l code'])) isHidden = true;
                    }
                });
            }
            if (!isHidden) visibleRows.push(acc);
        });

        // Apply sorting to visible rows
        visibleRows.sort((a, b) => {
            let valA = a[sortConfig.key];
            let valB = b[sortConfig.key];
            
            if (sortConfig.key === 'g/l code') {
                valA = a.rollupDetail && a.rollupParentCode ? Number(a.rollupParentCode) + (Number(a['g/l code'] || 0) / 100000000) : Number(valA || 0);
                valB = b.rollupDetail && b.rollupParentCode ? Number(b.rollupParentCode) + (Number(b['g/l code'] || 0) / 100000000) : Number(valB || 0);
            } else {
                valA = String(valA || '').toLowerCase();
                valB = String(valB || '').toLowerCase();
            }

            if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
            if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });

        return visibleRows;
    }, [coaData, searchTerm, filterCategory, filterType, balances, sortConfig, collapsedHeaders])

    const leafAccountOptions = useMemo(() => {
        const seen = new Set()
        return flattenedAccounts
            .filter((account) => account.headerType === 'leaf')
            .filter((account) => {
                const code = String(account['g/l code'])
                if (seen.has(code)) return false
                seen.add(code)
                return true
            })
            .map((account) => ({
                code: account['g/l code'],
                label: `${account['g/l code']} - ${account.name}`
            }))
    }, [flattenedAccounts])

    const updateMappingField = (moduleName, field, value) => {
        setAccountingMappings((prev) => ({
            ...prev,
            modules: {
                ...(prev?.modules || {}),
                [moduleName]: {
                    ...(prev?.modules?.[moduleName] || {}),
                    [field]: value
                }
            }
        }))
    }

    const updateMappingListField = (moduleName, listField, index, field, value) => {
        setAccountingMappings((prev) => {
            const list = [...(prev?.modules?.[moduleName]?.[listField] || [])]
            list[index] = {
                ...list[index],
                [field]: value
            }
            return {
                ...prev,
                modules: {
                    ...(prev?.modules || {}),
                    [moduleName]: {
                        ...(prev?.modules?.[moduleName] || {}),
                        [listField]: list
                    }
                }
            }
        })
    }

    const loadAccountingMappings = async () => {
        if (!company) return
        setIsMappingsLoading(true)
        try {
            const resp = await fetchServer("POST", {}, "getAccountingMappings", server)
            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to load accounting mappings')
            }
            setAccountingMappings(resp.mappings || null)
            setShowMappingsModal(true)
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to load accounting mappings')
            setAlertTimeout(4000)
        } finally {
            setIsMappingsLoading(false)
        }
    }

    const handleSaveAccountingMappings = async () => {
        if (!accountingMappings) return
        setIsMappingsSaving(true)
        try {
            const resp = await fetchServer("POST", {
                mappings: accountingMappings
            }, "updateAccountingMappings", server)
            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to save accounting mappings')
            }
            setAccountingMappings(resp.mappings || accountingMappings)
            setAlertState('success')
            setAlert(resp.mess || 'Accounting mappings saved successfully!')
            setAlertTimeout(3000)
            setShowMappingsModal(false)
            // loadBalances(true)
            hydrateFullAccountingSnapshot(true).catch((error) => {
                console.error('Error refreshing accounting snapshot after saving mappings:', error)
            })
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to save accounting mappings')
            setAlertTimeout(4000)
        } finally {
            setIsMappingsSaving(false)
        }
    }

    // ---- COA Logic ----
    const handleOpenCOAModal = (acc = null) => {
        if (acc) {
            setEditAcc(acc)
            setCoaForm({
                name: acc.name,
                'g/l code': acc['g/l code'],
                parentSectionId: acc.parentSectionId,
                category: acc.category,
                type: acc.type,
                vatType: acc.vatType || ''
            })
        } else {
            setEditAcc(null)
            setCoaForm({
                name: '',
                'g/l code': '',
                parentSectionId: coaData[0]?._id || '',
                category: 'Asset',
                type: 'Balance Sheet',
                vatType: ''
            })
        }
        setShowCOAModal(true)
    }

    // A setup helper draft (Shared/Guide/prefill.js) opens the add-account
    // form filled in: the section named in the draft and the next free code
    // in it, worked out as choosing that section by hand does. The person
    // saves it with the form's button. An account already in the chart by
    // that name is pointed out instead, so it is not added twice.
    usePrefill(['accounts'], ({ item }) => {
        if (!item?.name) return
        setActiveTab('COA')
        const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
        const already = coaData.some((section) => (section.accounts || []).some((acc) => same(acc.name, item.name)))
        if (already) {
            setAlertState('info')
            setAlert(`"${item.name}" is already in the chart of accounts.`)
            setAlertTimeout(5000)
            return
        }
        const section = coaData.find((sec) => same(sec.name, item.section)) || coaData[0]
        if (!section) return
        const codes = (section.accounts || []).map((acc) => Number(acc['g/l code'])).filter(Number.isFinite)
        const top = codes.length ? Math.max(...codes) : Number(section['begin-code'] || section['g/l code'])
        setEditAcc(null)
        setCoaForm({
            name: item.name,
            'g/l code': top + 10,
            parentSectionId: section._id,
            category: section.category || 'Asset',
            type: section.type || 'Balance Sheet',
            vatType: '',
        })
        setShowCOAModal(true)
    }, coaData.length > 0)

    const handleParentSectionChange = (e) => {
        const parentId = e.target.value;
        const parentSec = coaData.find(sec => sec._id === parentId);
        
        if (parentSec) {
            let maxCode = parentSec['begin-code'] || parentSec['g/l code'];
            if (parentSec.accounts && parentSec.accounts.length > 0) {
                maxCode = Math.max(...parentSec.accounts.map(a => Number(a['g/l code'])));
            }
            
            setCoaForm(prev => ({
                ...prev,
                parentSectionId: parentId,
                category: parentSec.category || 'Asset',
                type: parentSec.type || 'Balance Sheet',
                'g/l code': maxCode + 10
            }));
        } else {
            setCoaForm(prev => ({ ...prev, parentSectionId: parentId }));
        }
    }

    const handleSaveCOA = async () => {
        if (!coaForm.name || !coaForm['g/l code'] || !coaForm.parentSectionId) {
            setAlertState('error')
            setAlert('Please fill out all required fields (Name, G/L Code, Parent Section).')
            setAlertTimeout(3000)
            return
        }

        setIsSaving(true)
        try {
            const sectionToUpdate = coaData.find(sec => sec._id === coaForm.parentSectionId);
            if (!sectionToUpdate) throw new Error("Section not found");

            const { _id, ...sectionWithoutId } = sectionToUpdate;
            const updatedSection = { ...sectionWithoutId, accounts: [...(sectionToUpdate.accounts || [])] };
            
            const stored = editAcc ? (sectionToUpdate.accounts || []).find(a => Number(a['g/l code']) === Number(editAcc['g/l code'])) : null
            const costs = costSection(sectionToUpdate.name)
            // Spread first, so the sub header it sits under and anything else
            // kept on the account stays with it.
            const accPayload = {
                ...(stored || {}),
                ...(costs ? { vatType: coaForm.vatType } : {}),
                "g/l code": Number(coaForm['g/l code']),
                name: coaForm.name,
                category: coaForm.category,
                type: coaForm.type,
                "header-code": sectionToUpdate["g/l code"]
            };

            if (editAcc) {
                const accIndex = updatedSection.accounts.findIndex(a => Number(a['g/l code']) === Number(editAcc['g/l code']));
                if (accIndex !== -1) {
                    updatedSection.accounts[accIndex] = accPayload;
                } else {
                    updatedSection.accounts.push(accPayload);
                }
            } else {
                updatedSection.accounts.push(accPayload);
            }

            const resp = await fetchServer("POST", {
                database: company,
                collection: "ChartOfAccounts",
                prop: [{ name: sectionToUpdate.name }, updatedSection]
            }, "updateOneDoc", server);

            if (resp.err) {
                throw new Error(resp.mess || "Failed to update Chart of Accounts");
            }

            // The section save never changes the VAT of an account already
            // there, because another page may hold an old copy of it. Its VAT
            // goes the way the VAT page saves it.
            if (stored && costs && coaForm.vatType !== (stored.vatType || '')) {
                const vat = await fetchServer('POST', { kind: 'accounts', rows: [{ key: String(accPayload['g/l code']), was: accPayload['g/l code'] === Number(stored['g/l code']) ? stored.vatType || '' : coaForm.vatType, vatType: coaForm.vatType, vatCode: stored.vatCode || '' }] }, 'vat/choices/save', server)
                if (!vat?.ok || vat.missed) {
                    await loadCOA()
                    throw new Error(`The account was saved, but not its VAT. ${vat?.mess || 'Try again.'}`)
                }
            }

            setAlertState('success')
            setAlert('Account saved successfully!')
            setAlertTimeout(3000)
            setShowCOAModal(false)
            loadCOA()
        } catch (e) {
            setAlertState('error')
            setAlert(e.message || "An error occurred")
            setAlertTimeout(3000)
        } finally {
            setIsSaving(false)
        }
    }

    const handleDeleteCOA = async (acc, confirmed = false) => {
        if (!confirmed) {
            setDeleteAsk({ acc, checking: true })
            try {
                const resp = await fetchServer("POST", { fromDate: '1900-01-01', toDate: '2999-12-31', accountCode: Number(acc['g/l code']), skip: 0, limit: 1 }, "accounting/general-ledger", server)
                if (resp.err || !resp.ok) throw new Error(resp.mess || 'The server did not answer.')
                setDeleteAsk({ acc, lines: Number(resp.totalCount || 0) })
            } catch (error) {
                setDeleteAsk({ acc, failed: error.message || 'Try again.' })
            }
            return;
        }
        setDeleteAsk(null)
        
        setIsSaving(true)
        try {
            const sectionToUpdate = coaData.find(sec => sec._id === acc.parentSectionId);
            if (!sectionToUpdate) throw new Error("Section not found");

            const { _id, ...sectionWithoutId } = sectionToUpdate;
            const updatedSection = { 
                ...sectionWithoutId, 
                accounts: sectionToUpdate.accounts.filter(a => Number(a['g/l code']) !== Number(acc['g/l code'])) 
            };
            
            const resp = await fetchServer("POST", {
                database: company,
                collection: "ChartOfAccounts",
                prop: [{ name: sectionToUpdate.name }, updatedSection]
            }, "updateOneDoc", server);

            if (resp.err) {
                throw new Error(resp.mess || "Failed to update Chart of Accounts");
            }

            setAlertState('success')
            setAlert('Account deleted successfully!')
            setAlertTimeout(3000)
            loadCOA()
        } catch (e) {
            setAlertState('error')
            setAlert(e.message || "An error occurred")
            setAlertTimeout(3000)
        } finally {
            setIsSaving(false)
        }
    }

    const handleOpenDrillDown = (acc, side) => {
        setDrillDown({ glCode: String(acc['g/l code']), accountName: acc.name, side })
    }
    // The lines load here, not on the press, so a drill-down found again on
    // Back loads its lines too.
    const drillLoading = useRef('')
    useEffect(() => {
        const glCode = drillDown?.glCode
        if (!glCode || rawLedger?.[glCode] || drillLoading.current === glCode) return
        drillLoading.current = glCode
        loadDrillLines(glCode).finally(() => { drillLoading.current = '' })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drillDown?.glCode, fromDate, toDate])
    const loadDrillLines = async (glCode) => {

        setIsDrillDownLoading(true)
        try {
            const resp = await fetchServer("POST", {
                fromDate,
                toDate,
                accountCode: glCode,
                filters: { accountCode: Number(glCode) },
                includeRawLedger: true
            }, "accounting/account-ledger", server)

            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to load account ledger')
            }

            setRawLedger((prev) => ({
                ...(prev || {}),
                [glCode]: Array.isArray(resp.ledger) ? resp.ledger : []
            }))
            // setDrillDown((prev) => prev?.glCode === glCode ? {
            //     ...prev,
            //     balance: resp.balance || null,
            //     openingBaseClosingDate: resp.meta?.openingBaseClosingDate || resp.meta?.openingBaseClosing?.closingDate || null,
            // } : prev)
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to load account ledger')
            setAlertTimeout(4000)
        } finally {
            setIsDrillDownLoading(false)
        }
    }

    const handleClearCache = async () => {
        if (!company || !companyRecord) return;
        const userId = companyRecord?.emailid || 'admin';
        
        setAlertState('info');
        setAlert('Clearing local cache...');
        
        try {
            // 1. Clear COA cache
            await setAppCache(company, userId, 'chartOfAccounts', null);
            
            // 2. Clear current period balances cache
            const balCacheKey = `journal-balances-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`;
            const ledCacheKey = `journal-ledger-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`;
            const snapshotCacheKey = `journal-snapshot-v${ACCOUNTING_UI_CACHE_VERSION}-${fromDate}-${toDate}`;
            await setAppCache(company, userId, balCacheKey, null);
            await setAppCache(company, userId, ledCacheKey, null);
            await setAppCache(company, userId, snapshotCacheKey, null);
            
            setAlertState('success');
            setAlert('Cache cleared! Force reloading fresh data...');
            setAlertTimeout(3000);
            
            // 3. Clear local states to force the UI to show the full-page loader on fresh load
            setBalances({});
            setAccountingSnapshotMeta(null);
            setRawLedger({});
            setReportData({
                trialBalance: { rows: [], totals: { debit: 0, credit: 0, openingBalance: 0, net: 0 } },
                profitLoss: {
                    revenue: [],
                    costOfSales: [],
                    expenses: [],
                    totals: { revenue: 0, costOfSales: 0, grossProfit: 0, expenses: 0, netIncome: 0 }
                },
                balanceSheet: {
                    assets: [],
                    liabilities: [],
                    equity: [],
                    totals: { assets: 0, liabilities: 0, equity: 0, liabilitiesAndEquity: 0 }
                }
            });
            
            // 4. Trigger fresh load
            loadCOA();
            hydrateFullAccountingSnapshot(true);
        } catch (error) {
            console.error('Error clearing cache:', error);
            setAlertState('error');
            setAlert('Failed to clear cache');
        }
    };

    const handleInitializeCOA = async () => {
        // Show progress dialog immediately (no window.confirm)
        setInitProgress({ steps: [{ label: 'Connecting to server...', status: 'pending' }], done: false });
        setIsSaving(true);
        try {
            const addStep = (label, status = 'pending') =>
                setInitProgress(prev => prev ? { ...prev, steps: [...prev.steps, { label, status }] } : prev);
            const completeStep = (label, status = 'success') =>
                setInitProgress(prev => prev ? {
                    ...prev,
                    steps: prev.steps.map(s => s.label === label ? { ...s, status } : s)
                } : prev);

            completeStep('Connecting to server...', 'success');
            addStep('Sending initialization request to backend...');

            const resp = await fetchServer("POST", {}, "initializeChartOfAccounts", server);

            completeStep('Sending initialization request to backend...', resp.ok ? 'success' : 'error');

            if (!resp.ok) throw new Error(resp.mess || 'Failed to initialize');

            // Show per-section results if server returned details
            const sections = [
                'Assets','Liabilities','Equity','Revenue','Expenses','Cost of Goods Sold'
            ];
            sections.forEach(s => addStep(`Checking: ${s}`, 'success'));

            addStep(`✔ ${resp.insertedSections} section(s) added, ${resp.insertedAccounts} account(s) merged.`, 'success');

            setInitProgress(prev => prev ? { ...prev, done: true, summary: resp.mess } : prev);
            loadCOA();
            hydrateFullAccountingSnapshot(true).catch((error) => {
                console.error('Error loading accounting snapshot after initialization:', error);
            });
        } catch (e) {
            setInitProgress(prev => prev ? {
                ...prev,
                done: true,
                error: e.message || 'Initialization failed'
            } : prev);
        } finally {
            setIsSaving(false);
        }
    }

    // ---- Journal Logic ----
    const handleAddJournalLine = (postingIndex) => {
        setJournalForm(prev => {
            const postings = [...prev.postings];
            postings[postingIndex] = { ...postings[postingIndex], lines: [...postings[postingIndex].lines, { accountCode: '', accountName: '', debit: 0, credit: 0, costLines: postings[postingIndex].lines[postings[postingIndex].lines.length - 1]?.costLines || [] }] };
            return { ...prev, postings };
        })
    }

    const handleRemoveJournalLine = (postingIndex, lineIndex) => {
        setJournalForm(prev => {
            const postings = [...prev.postings];
            postings[postingIndex] = { ...postings[postingIndex], lines: postings[postingIndex].lines.filter((_, i) => i !== lineIndex) };
            return { ...prev, postings };
        })
    }

    const handleJournalLineChange = (postingIndex, lineIndex, field, value) => {
        setJournalForm(prev => {
            const postings = [...prev.postings];
            const newLines = [...postings[postingIndex].lines];
            newLines[lineIndex] = { ...newLines[lineIndex], [field]: value };
            if (field === 'accountCode') {
                const acc = flattenedAccounts.find(a => String(a['g/l code']) === String(value));
                if (acc) newLines[lineIndex].accountName = acc.name;
            }
            postings[postingIndex] = { ...postings[postingIndex], lines: newLines };
            return { ...prev, postings };
        })
    }

    const handlePostingFieldChange = (postingIndex, field, value) => {
        setJournalForm(prev => {
            const postings = [...prev.postings];
            postings[postingIndex] = { ...postings[postingIndex], [field]: value };
            return { ...prev, postings };
        })
    }

    const handleAddPosting = () => {
        setJournalForm(prev => ({ ...prev, postings: [...prev.postings, emptyPosting()] }))
    }

    const handleRemovePosting = (postingIndex) => {
        setJournalForm(prev => ({ ...prev, postings: prev.postings.filter((_, i) => i !== postingIndex) }))
    }

    const journalPostingTotals = (posting) => {
        let totalDebit = 0, totalCredit = 0;
        (posting.lines || []).forEach(l => {
            totalDebit += Number(l.debit) || 0;
            totalCredit += Number(l.credit) || 0;
        })
        return { totalDebit, totalCredit };
    }

    const handleSaveJournal = async () => {
        // Each posting must independently balance, a batch doesn't average
        // out across postings, every one of them is its own real document.
        for (let i = 0; i < journalForm.postings.length; i += 1) {
            const { totalDebit, totalCredit } = journalPostingTotals(journalForm.postings[i]);
            if (totalDebit !== totalCredit) {
                setAlertState('error')
                setAlert(`Posting ${i + 1}: Total Debits (${totalDebit}) must equal Total Credits (${totalCredit})`)
                setAlertTimeout(4000)
                return;
            }
            if (totalDebit === 0) {
                setAlertState('error')
                setAlert(`Posting ${i + 1}: must have a non-zero amount.`)
                setAlertTimeout(3000)
                return;
            }
        }

        setIsSaving(true)
        try {
            const resp = await fetchServer("POST", { postings: journalForm.postings }, "accounting/createJournalBatch", server);

            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || "Failed to save Journal Entry");
            }

            setAlertState('success')
            setAlert(resp.mess || 'Journal Entry posted successfully!')
            setAlertTimeout(3000)
            setShowJournalModal(false)
            setJournalForm({ postings: [emptyPosting()] })
            hydrateFullAccountingSnapshot(true).catch((error) => {
                console.error('Error refreshing accounting snapshot after saving journal entry:', error);
            });
            loadGeneralLedger(0).catch(() => {});
        } catch (e) {
            setAlertState('error')
            setAlert(e.message || "An error occurred")
            setAlertTimeout(3000)
        } finally {
            setIsSaving(false)
        }
    }

    // "Posting Group" is what lets several flat spreadsheet rows become
    // several independently-balanced postings in one batch, rows sharing
    // the same group value become one posting's lines[], matching
    // createJournalBatch's shape exactly (see handleImportJournalFile).
    const handleExportJournalTemplate = () => {
        const wb = XLSX.utils.book_new()
        const exampleRows = [
            [1, new Date().toISOString().slice(0, 10), 'Example Ref 1', 'Example description', '', 1000, 0],
            [1, new Date().toISOString().slice(0, 10), 'Example Ref 1', 'Example description', '', 0, 1000],
        ]
        const headers = costs.on ? [...JOURNAL_IMPORT_HEADERS, COST_LINES_HEADER] : JOURNAL_IMPORT_HEADERS
        const ws1 = XLSX.utils.aoa_to_sheet([headers, ...exampleRows])
        ws1['!cols'] = headers.map(() => ({ width: 20 }))
        XLSX.utils.book_append_sheet(wb, ws1, 'Journal Entries')

        const accountsHeaders = ['G/L Code', 'Account Name', 'Category', 'Manual Posting Allowed']
        const accountsRows = flattenedAccounts
            .filter(a => a.headerType === 'leaf')
            .map(a => [a['g/l code'], a.name, a.category, (a.allowManualPosting === false || a.systemOnly === true) ? 'No' : 'Yes'])
        const ws2 = XLSX.utils.aoa_to_sheet([accountsHeaders, ...accountsRows])
        ws2['!cols'] = accountsHeaders.map(() => ({ width: 22 }))
        XLSX.utils.book_append_sheet(wb, ws2, 'Valid Accounts')
        if (costs.on) {
            const ws3 = XLSX.utils.aoa_to_sheet([['Type', 'Name', 'Code'], ...costs.lines.filter((l) => l.status !== 'closed').map((l) => [costs.types.find((t) => t._id === l.typeId)?.name || '', l.name, l.code || ''])])
            ws3['!cols'] = [{ width: 18 }, { width: 30 }, { width: 14 }]
            XLSX.utils.book_append_sheet(wb, ws3, 'Cost lines')
        }

        XLSX.writeFile(wb, `Journal_Entry_Template_${new Date().toISOString().slice(0, 10)}.xlsx`)
    }

    // Strict, all-errors-before-creating-anything import: parses the filled
    // template, validates every row against the same rules the server's
    // validateJournalLines enforces (invalid/header/reserved account,
    // debit+credit both-set-or-neither, per-group balance), and only calls
    // createJournalBatch if the WHOLE sheet is clean.
    const handleImportJournalFile = async (event) => {
        const file = event.target.files?.[0]
        if (!file) return
        setJournalImporting(true)
        setJournalImportErrors(null)
        try {
            const data = await file.arrayBuffer()
            const wb = XLSX.read(data, { type: 'array' })
            const sheetName = wb.SheetNames.find(n => n.toLowerCase().includes('journal')) || wb.SheetNames[0]
            const sheet = wb.Sheets[sheetName]
            const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })

            if (!rows.length) {
                setJournalImportErrors(['The uploaded file has no rows.'])
                return
            }

            const headerRow = (rows[0] || []).map(h => String(h || '').trim())
            // The cost lines column is optional, so a template saved before the module still fits.
            const headersMatch = (headerRow.length === JOURNAL_IMPORT_HEADERS.length || (costs.on && headerRow.length === JOURNAL_IMPORT_HEADERS.length + 1 && headerRow[JOURNAL_IMPORT_HEADERS.length] === COST_LINES_HEADER))
                && JOURNAL_IMPORT_HEADERS.every((h, i) => headerRow[i] === h)
            if (!headersMatch) {
                setJournalImportErrors([
                    'Column headers do not match the expected template. Export a fresh template and fill that in rather than changing the column names or their order.',
                    `Expected columns (in this exact order): ${JOURNAL_IMPORT_HEADERS.join(' | ')}`,
                    `Found columns: ${headerRow.filter(Boolean).join(' | ') || '(none)'}`,
                ])
                return
            }

            const dataRows = rows.slice(1).filter(r => (r || []).some(cell => String(cell || '').trim() !== ''))
            if (!dataRows.length) {
                setJournalImportErrors(['No data rows found below the header row.'])
                return
            }

            const accountByCode = new Map(flattenedAccounts.map(a => [String(a['g/l code']), a]))
            const errors = []
            const groups = new Map()

            dataRows.forEach((row, idx) => {
                const rowNum = idx + 2 // +1 for header row, +1 for 1-indexing
                const [groupRaw, postingDateRaw, reference, notes, accountCodeRaw, debitRaw, creditRaw, costLinesRaw] = row
                const group = String(groupRaw || '').trim()
                if (!group) {
                    errors.push(`Row ${rowNum}: Posting Group is required.`)
                    return
                }

                let normalizedDate = String(postingDateRaw || '').trim()
                if (postingDateRaw instanceof Date) {
                    normalizedDate = postingDateRaw.toISOString().slice(0, 10)
                } else if (typeof postingDateRaw === 'number' && XLSX.SSF) {
                    const parsed = XLSX.SSF.parse_date_code(postingDateRaw)
                    normalizedDate = parsed ? `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}` : normalizedDate
                }
                if (!normalizedDate || Number.isNaN(new Date(normalizedDate).getTime())) {
                    errors.push(`Row ${rowNum} (Posting Group ${group}): Posting Date "${postingDateRaw}" is not a valid date.`)
                }

                const accountCode = String(accountCodeRaw || '').trim()
                const account = accountByCode.get(accountCode)
                if (!accountCode) {
                    errors.push(`Row ${rowNum} (Posting Group ${group}): Account Code is required.`)
                } else if (!account) {
                    errors.push(`Row ${rowNum} (Posting Group ${group}): G/L code "${accountCode}" does not exist in the Chart of Accounts.`)
                } else {
                    if (account.headerType === 'header' || account.headerType === 'sub-header') {
                        errors.push(`Row ${rowNum} (Posting Group ${group}): G/L code ${accountCode} (${account.name}) is a header account, not a posting account.`)
                    }
                    if (account.allowManualPosting === false || account.systemOnly === true) {
                        errors.push(`Row ${rowNum} (Posting Group ${group}): G/L code ${accountCode} (${account.name}) is a reserved/system-only account and cannot be posted manually.`)
                    }
                }

                const debit = Number(debitRaw) || 0
                const credit = Number(creditRaw) || 0
                if ((debit > 0 && credit > 0) || (debit <= 0 && credit <= 0)) {
                    errors.push(`Row ${rowNum} (Posting Group ${group}): must contain either a Debit or a Credit amount, but not both and not neither (incompatible entry).`)
                }

                const costLines = []
                if (costs.on) String(costLinesRaw || '').split(';').map((w) => w.trim().toLowerCase()).filter(Boolean).forEach((word) => {
                    const found = costs.lines.filter((l) => l.status !== 'closed' && [l.name, l.code].some((n) => String(n || '').toLowerCase() === word))
                    if (found.length === 1) costLines.push(found[0]._id)
                    else errors.push(`Row ${rowNum} (Posting Group ${group}): cost line "${word}" ${found.length ? 'fits more than one, so use its code' : 'is not on the Cost lines sheet'}.`)
                })

                if (!groups.has(group)) {
                    groups.set(group, { postingDate: normalizedDate, reference: String(reference || ''), notes: String(notes || ''), lines: [] })
                }
                groups.get(group).lines.push({ accountCode, accountName: account?.name || '', debit, credit, ...(costLines.length ? { costLines } : {}) })
            })

            groups.forEach((groupData, key) => {
                if (groupData.lines.length < 2) {
                    errors.push(`Posting Group ${key}: needs at least two lines (has ${groupData.lines.length}).`)
                }
                const totalDebit = round2(groupData.lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0))
                const totalCredit = round2(groupData.lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0))
                if (totalDebit !== totalCredit) {
                    errors.push(`Posting Group ${key}: Total Debits (${totalDebit.toFixed(2)}) does not equal Total Credits (${totalCredit.toFixed(2)}).`)
                }
            })

            if (errors.length) {
                setJournalImportErrors(errors)
                return
            }

            const postings = Array.from(groups.values()).map(g => ({ postingDate: g.postingDate, reference: g.reference, notes: g.notes, lines: g.lines }))
            const resp = await fetchServer("POST", { postings }, "accounting/createJournalBatch", server)
            if (resp.err || !resp.ok) {
                setJournalImportErrors([resp.mess || 'Failed to post the imported journal batch.'])
                return
            }

            setAlertState('success')
            setAlert(resp.mess || 'Journal batch imported and posted successfully!')
            setAlertTimeout(3000)
            setShowJournalModal(false)
            loadGeneralLedger(0).catch(() => {})
            hydrateFullAccountingSnapshot(true).catch(() => {})
        } catch (error) {
            setJournalImportErrors([error.message || 'Failed to parse the uploaded file. Make sure it is a valid .xlsx file exported from the template.'])
        } finally {
            setJournalImporting(false)
            if (journalImportFileRef.current) journalImportFileRef.current.value = ''
        }
    }

    // Build Closing / Build with Ledger used to be here, removed, not just
    // hidden: confirmed by tracing the actual backend routes that
    // compute-closings-range (Build Monthly Closings / Build Monthly +
    // Ledgers) explicitly reuses compute-closing's exact per-month logic
    // while walking every month from the earliest posting through the
    // current one, a strict superset, always including whatever month
    // these two single-month buttons targeted. handleComputeClosing (their
    // only caller) was removed with them.
    //
    // Single source of truth for every button in the Monthly Closing/GL
    // toolbar's tooltip AND its "What do these actions do?" help panel below
    // (which just renders this whole array), every button's `title` prop
    // pulls from here via getActionHelp(label) instead of a separately
    // hand-written string, so the two can never drift out of sync, including
    // for whatever gets added here next: add one entry, reference it from
    // the button, and it's automatically documented in both places at once.
    // `desktopOnly` mirrors a button's own visibility condition so the help
    // panel never describes something that isn't actually on screen.
    const closingActionHelp = [
        {
            label: 'Confirm closing',
            title: 'Mark the closing as reviewed. Confirmed closings can still be corrected before they are locked.',
        },
        {
            label: 'Lock closing',
            title: 'Lock the closing to prevent normal recompute. Admin override is required to change it.',
        },
        {
            label: 'Rebuild closing',
            title: 'Rebuild the currently selected last closing from the latest source records.',
        },
        {
            label: 'Build monthly closings',
            title: 'Build missing month-end closing snapshots (from the earliest posting through the selected period) so opening balances load from saved closings instead of recalculating all history. Uses the real General Ledger, the same source every report and dashboard total reads from.',
        },
        {
            label: 'Build monthly closings with ledgers',
            title: 'Same as Build monthly closings, and also stores raw ledger traces in each closing snapshot for audit drill-down. Heavier to run, so use it when you need proof lines rather than for routine catch-up.',
        },
        {
            label: 'Open monthly closings',
            title: 'View all monthly closing builds, summaries, audit state, and locking controls.',
        },
        {
            label: 'Find late changes',
            title: 'Detect backdated or changed transactions that may affect previous closings and add those closings to the recheck queue.',
        },
        {
            label: 'Open the recheck queue',
            title: 'Open the list of closing dates waiting to be reprocessed.',
        },
        {
            label: 'Run the recheck queue',
            title: 'Recompute queued closings that are not locked, then refresh accounting summaries.',
        },
        {
            label: 'Run the queue, locked months too',
            title: 'Admin-only queue processing for locked closings. Use carefully when a locked period must be corrected.',
        },
        {
            label: 'Populate GL backlog',
            title: "One-time (re-runnable) tool: posts real General Ledger entries for existing Sales/Orders, Purchase, Inventory, Asset, and Business Partner records that don't have one yet, including into already-locked historical periods. Safe to run more than once, already-posted records are skipped, never duplicated.",
        },
        {
            label: 'Migrate old desktop data',
            desktopOnly: true,
            title: "Desktop build only, tenant super admin only. One-time (re-runnable) tool for an old local install upgraded from a pre-accounting version of this app: posts missing General Ledger entries for this computer's historical Sales, Purchase, and Inventory records from before this app's accounting engine existed, fixing dashboard totals (like Sales Amount) that silently omitted anything from before the upgrade.",
        },
    ]

    const getActionHelp = (label) => closingActionHelp.find((item) => item.label === label)?.title || ''

    const buildGlQueryFilters = (filtersOverride = glFilters, fromOverride = fromDate, toOverride = toDate) => ({
        fromDate: fromOverride,
        toDate: toOverride,
        sourceCollection: filtersOverride.sourceCollection || undefined,
        accountCode: filtersOverride.accountCode || undefined,
        reversed: filtersOverride.reversed || undefined,
        documentType: filtersOverride.documentType || undefined,
        entryType: filtersOverride.entryType || undefined,
        handlerId: filtersOverride.handlerId || undefined,
        reference: filtersOverride.reference || undefined,
        notes: filtersOverride.notes || undefined,
        documentNo: filtersOverride.documentNo || undefined,
        costLine: filtersOverride.costLine || undefined,
    })

    // A human-readable summary of every active filter, for the exported
    // report's "Filters Applied" block, kept in sync with buildGlQueryFilters
    // by construction (same source fields), just labeled for display.
    const buildGlFiltersSummary = () => {
        const sourceLabel = glFilters.sourceCollection === '__journal__' ? 'Journal (manual) only' : (glFilters.sourceCollection || '')
        const accountLabel = glFilters.accountCode ? (flattenedAccounts.find(a => String(a['g/l code']) === String(glFilters.accountCode)) ? `${glFilters.accountCode} - ${flattenedAccounts.find(a => String(a['g/l code']) === String(glFilters.accountCode)).name}` : glFilters.accountCode) : ''
        const reversedLabel = glFilters.reversed === 'reversed' ? 'Reversed only' : glFilters.reversed === 'not-reversed' ? 'Not reversed only' : ''
        return {
            Source: sourceLabel,
            Account: accountLabel,
            'Reversed status': reversedLabel,
            'Document Type contains': glFilters.documentType,
            'Entry Type contains': glFilters.entryType,
            'Handler Id contains': glFilters.handlerId,
            'Reference contains': glFilters.reference,
            'Description contains': glFilters.notes,
            'Document No contains': glFilters.documentNo,
            ...(costs.on ? { 'Cost line': glFilters.costLine ? costs.nameOf(glFilters.costLine) : '' } : {}),
        }
    }

    const loadGeneralLedger = async (page = 0, filtersOverride = glFilters, fromOverride = fromDate, toOverride = toDate) => {
        if (!company) return;
        setGlLoading(true)
        try {
            const resp = await fetchServer("POST", {
                ...buildGlQueryFilters(filtersOverride, fromOverride, toOverride),
                skip: page * glPageSize,
                limit: glPageSize,
            }, "accounting/general-ledger", server)

            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to load general ledger')
            }

            setGlRows(Array.isArray(resp.rows) ? resp.rows : [])
            setGlTotalCount(resp.totalCount || 0)
            setGlPage(page)
            setGlFailed('')
        } catch (error) {
            setGlFailed(error.message || 'The general ledger could not be loaded.')
            setAlertState('error')
            setAlert(error.message || 'Failed to load general ledger')
            setAlertTimeout(4000)
        } finally {
            setGlLoading(false)
        }
    }

    // Commits the draft filters/date-range (freely editable, live-filtering
    // whatever's already on screen, see displayedGlRows) into the applied
    // state that actually queries the server. This is the only thing that
    // should trigger a GL fetch from filter changes, the effect below no
    // longer depends on glFilters/fromDate/toDate directly, so editing a
    // dropdown alone never hits the network.
    const applyGlFilters = () => {
        setGlFilters(draftGlFilters)
        setFromDate(draftFromDate)
        setToDate(draftToDate)
        loadGeneralLedger(0, draftGlFilters, draftFromDate, draftToDate)
    }

    // Client-side pass over whatever page of GL rows is already loaded, using
    // the DRAFT filters, gives instant feedback while typing/selecting,
    // without waiting for Apply/Refresh's server round trip. Only covers
    // fields present on the flattened row shape the server already returns;
    // anything not comparable here just isn't narrowed until Apply commits
    // it into an actual server query.
    const displayedGlRows = glRows.filter((row) => {
        const contains = (value, needle) => String(value || '').toLowerCase().includes(String(needle).toLowerCase())
        if (draftGlFilters.sourceCollection) {
            if (draftGlFilters.sourceCollection === '__journal__') {
                if (row.source) return false
            } else if (row.source !== draftGlFilters.sourceCollection) {
                return false
            }
        }
        if (draftGlFilters.accountCode && String(row.accountCode) !== String(draftGlFilters.accountCode)) return false
        if (draftGlFilters.reversed === 'reversed' && !row.reversedAt) return false
        if (draftGlFilters.reversed === 'not-reversed' && row.reversedAt) return false
        if (draftGlFilters.documentType && !contains(row.documentType, draftGlFilters.documentType)) return false
        if (draftGlFilters.entryType && !contains(row.entryType, draftGlFilters.entryType)) return false
        if (draftGlFilters.handlerId && !contains(row.handlerId, draftGlFilters.handlerId)) return false
        if (draftGlFilters.reference && !contains(row.reference, draftGlFilters.reference)) return false
        if (draftGlFilters.notes && !contains(row.desc, draftGlFilters.notes)) return false
        if (draftGlFilters.costLine && !(row.costLines || []).includes(draftGlFilters.costLine)) return false
        if (draftGlFilters.documentNo && !contains(row.documentNo, draftGlFilters.documentNo)) return false
        return true
    })

    // Export needs every row matching the filters, not the current page.
    // A separate fetch (exportAll:true bypasses the interactive pagination
    // cap server-side) that doesn't touch the on-screen table's state.
    const fetchAllMatchingGlRows = async () => {
        const resp = await fetchServer("POST", {
            ...buildGlQueryFilters(),
            exportAll: true,
        }, "accounting/general-ledger", server)
        if (resp.err || !resp.ok) {
            throw new Error(resp.mess || 'Failed to load general ledger for export')
        }
        return Array.isArray(resp.rows) ? resp.rows : []
    }

    // Only re-fetches on tab entry/company switch or a page-size change.
    // Filter/date-range edits no longer trigger a server round trip on their
    // own; they sit in draftGlFilters/draftFromDate/draftToDate (live-
    // filtering whatever's already loaded, see displayedGlRows) until Apply
    // or Refresh commits them via applyGlFilters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (company && activeTab === 'JOURNALS') {
            loadGeneralLedger(0)
        }
        // loadGeneralLedger is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, activeTab, glPageSize, glTurn])

    const handleGoToSource = (row) => {
        const route = GL_SOURCE_ROUTE_MAP[row.source]
        const tell = (state, text) => { setAlertState(state); setAlert(text); setAlertTimeout(9000) }
        if (!route) {
            tell('info', 'This entry\'s module has no page that opens one record. Open entry shows everything known about it.')
            return;
        }
        // Said here, before leaving the ledger: the module would only open
        // empty or refuse, and the person would not know why.
        const page = route.slice(1)
        const name = sourceModule[route] || 'that module'
        if (!(enabledModules || []).includes(page)) {
            tell('error', `This entry came from ${name}, which is turned off for this workspace, so the record cannot be opened. Open entry shows everything the entry holds.`)
            return;
        }
        if (!(isAdmin || perms.includes('all') || perms.includes(page))) {
            tell('error', `This entry came from ${name}, and you do not have access to ${name}. Ask a workspace admin for access to open the record. Open entry shows everything the entry holds.`)
            return;
        }
        const firstDay = currentDayWindow(getSessionStart).start
        if (!canSeeBacklog(companyRecord, allowBacklogs) && row.postingDate && String(row.postingDate).slice(0, 10) < firstDay) {
            tell('error', `This entry is dated ${String(row.postingDate).slice(0, 10)}. Without backlog access you can open records from the current business day only. Ask a workspace admin for backlog access.`)
            return;
        }
        const params = glSourceParams(row)
        // A recovery's own date is the day the money came back; Inventory
        // finds the count from the sourceId, and the person is a fallback for
        // entries whose session can no longer be found.
        if (row.source === 'POSSessions' && row.handlerId) params.openGlHandler = row.handlerId
        // Through the shared link, so this page's place (tab, drill-down, open
        // entry) is kept for Back, and the module offers Back to General Ledger.
        const go = linkTo(page, params, 'General Ledger')
        if (go) go()
    }

    const handleReverseGlRow = async (row, confirmed = false) => {
        if (!row.canReverse) return;
        if (!confirmed) { setReverseAsk(row); return; }
        setGlReversing(true)
        try {
            const resp = await fetchServer("POST", { entryId: row._id }, "reverseGeneralLedgerEntry", server)
            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to reverse entry')
            }
            setAlertState('success')
            setAlert(resp.mess || 'Entry reversed successfully.')
            setAlertTimeout(3000)
            setGlDetailRow(null)
            loadGeneralLedger(glPage)
            hydrateFullAccountingSnapshot(true).catch(() => {})
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to reverse entry')
            setAlertTimeout(4000)
        } finally {
            setGlReversing(false)
        }
    }

    const fmtGlAmt = (n) => (n ? Number(n).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-')
    const fmtGlDate = (d) => (d ? new Date(Number(d) || d).toLocaleString() : '-')

    const handleExportGl = async (format) => {
        setGlExporting(true)
        try {
            const rows = await fetchAllMatchingGlRows()
            const compInfo = { name: companyRecord?.name || 'Enterprise', logoUrl: centralCompany?.logoUrl || null }
            const dRange = { startDate: fromDate, endDate: toDate }
            const filtersSummary = buildGlFiltersSummary()
            if (format === 'excel') {
                await exportGlToExcel(tagged(rows), compInfo, dRange, filtersSummary, 'General Ledger')
            } else {
                await exportGlToPDF(tagged(rows), compInfo, dRange, filtersSummary, 'General Ledger')
            }
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to export General Ledger')
            setAlertTimeout(4000)
        } finally {
            setGlExporting(false)
        }
    }

    // ---- Who may do what. The server checks each of these again on its own
    // (modulePermissions.js ROUTE_RULES, assertChartOfAccountsWriteAllowed,
    // isAdmin in accounting.js); hiding a button only spares a refusal. ----
    const perms = companyRecord?.permissions || []
    const isAdmin = companyRecord?.status === 'admin'
    const mayPost = isAdmin || perms.includes('all') || perms.includes('journals')
    const linkTo = useModuleLink()
    const openVatSetUp = isAdmin ? linkTo('settings', { view: 'vat' }, 'Journals') : undefined
    const vatMinDate = canSeeBacklog(companyRecord, allowBacklogs) ? '' : currentDayWindow(getSessionStart).start

    const money = (value) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const who = (id) => {
        if (!id) return ''
        const key = String(id)
        const person = (employees || []).find((employee) => String(employee.i_d) === key)
        if (person) return `${`${person.firstName || ''} ${person.lastName || ''}`.trim() || key} (${key})`
        const profile = (profiles || []).find((item) => item.emailid === key)
        return profile?.name ? `${profile.name} (${key})` : key
    }
    const plural = (n, one, many) => `${Number(n || 0).toLocaleString()} ${Number(n) === 1 ? one : many}`

    // Figures for the whole chart, whatever the search or folded sections.
    // The table foot keeps the old rule of adding up the accounts on show.
    const allTotals = useMemo(() => Object.values(balances || {}).reduce((sum, bal) => {
        if (!bal || bal.rollupDetail || bal.rolledUpTo) return sum
        return {
            debit: sum.debit + Number(bal.periodDebit ?? bal.debit ?? 0),
            credit: sum.credit + Number(bal.periodCredit ?? bal.credit ?? 0),
            net: sum.net + Number(bal.net || 0),
        }
    }, { debit: 0, credit: 0, net: 0 }), [balances])
    const postingAccountCount = useMemo(() => coaData.reduce((count, section) => count + (section.accounts || []).filter((acc) => acc['g/l code'] && (acc['header-type'] || 'leaf') === 'leaf').length, 0), [coaData])
    const shownLeaves = flattenedAccounts.filter((a) => a.headerType === 'leaf' && !a.rollupDetail)
    const shownTotals = shownLeaves.reduce((sum, a) => ({
        opening: sum.opening + (a.openingBalance || 0),
        debit: sum.debit + (a.debitBalance || 0),
        credit: sum.credit + (a.creditBalance || 0),
        period: sum.period + (a.periodNetBalance || 0),
        net: sum.net + (a.netBalance || 0),
    }), { opening: 0, debit: 0, credit: 0, period: 0, net: 0 })
    const balancesWaiting = isBalancesLoading && Object.keys(balances || {}).length === 0
    const balanced = Math.abs(allTotals.net) < 0.01
    const figure = (value) => (balancesWaiting ? '...' : money(value))

    const sourceModule = { '/pos': 'POS', '/accommodations': 'Accommodation', '/sales': 'Sales', '/expenses': 'Expenses', '/assets': 'Assets', '/business-partners': 'Customers and Vendors', '/inventory': 'Inventory', '/delivery': 'Delivery', '/purchase': 'Purchase', '/folios': 'Folios', '/returns': 'Returns', '/front-office': 'Front office' }
    const sourceRoute = (row) => {
        // The button shows even without access to the module, so pressing it
        // can say why the record will not open (handleGoToSource).
        return GL_SOURCE_ROUTE_MAP[row?.source] || ''
    }

    // ---- Dates, shared by every tab ----
    const applyDates = () => (activeTab === 'JOURNALS' ? applyGlFilters() : applyAccountingDateRange())
    const pickPreset = (preset) => {
        const { from, to } = setDatePreset(preset)
        if (activeTab === 'JOURNALS') loadGeneralLedger(0, glFilters, from, to)
    }
    const datesChanged = draftFromDate !== fromDate || draftToDate !== toDate
    const dateFields = (
        <>
            <Field label='From'>
                <input type='date' value={draftFromDate} max={draftToDate || undefined} onChange={(e) => setDraftFromDate(e.target.value)} />
            </Field>
            <Field label='To'>
                <input type='date' value={draftToDate} min={draftFromDate || undefined} onChange={(e) => setDraftToDate(e.target.value)} />
            </Field>
            <Field label='Quick dates'>
                <select value='' onChange={(e) => { if (e.target.value) pickPreset(e.target.value) }}>
                    <option value=''>Choose a period</option>
                    <option value='MTD'>This month so far</option>
                    <option value='QTR'>This quarter so far</option>
                    <option value='YTD'>This year so far</option>
                    <option value='30D'>Last 30 days</option>
                </select>
            </Field>
            <Button variant={datesChanged ? 'primary' : 'secondary'} onClick={applyDates} disabled={!draftFromDate || !draftToDate || (activeTab !== 'JOURNALS' && !datesChanged)}>Show these dates</Button>
        </>
    )

    // ---- General Ledger lines, used by the Journals tab and every drill-down ----
    const GL_COLUMNS = [
        { key: 'postingDate', label: 'Posting date', date: true },
        { key: 'documentNo', label: 'Document no' },
        { key: 'reference', label: 'Reference' },
        { key: 'desc', label: 'Description' },
        { key: 'source', label: 'Source' },
        { key: 'documentType', label: 'Document type' },
        { key: 'entryType', label: 'Entry type' },
        { key: 'handlerId', label: 'Handled by' },
        { key: 'accountCode', label: 'Account code' },
        { key: 'accountName', label: 'Account name' },
        { key: 'accountType', label: 'Account type' },
        ...(costs.on ? [{ key: 'costLines', label: 'Cost lines' }] : []),
        { key: 'debit', label: 'Debit', number: true },
        { key: 'credit', label: 'Credit', number: true },
        { key: 'balAccountCode', label: 'Balancing account code' },
        { key: 'balAccountType', label: 'Balancing account type' },
        { key: 'reversedAt', label: 'Reversed' },
    ]
    const glCell = (column, row) => {
        if (column.key === 'source') return <Tag tone={row.source ? '' : 'info'}>{row.source || 'Journal'}</Tag>
        if (column.key === 'handlerId') return who(row.handlerId) || '-'
        if (column.key === 'costLines') return costs.words(row.costLines) || 'Not tagged'
        if (column.number) return fmtGlAmt(row[column.key])
        if (column.key === 'reversedAt') return row.reversedAt ? <Tag tone='warn'>Reversed</Tag> : 'No'
        const value = row[column.key]
        return value === null || value === undefined || value === '' ? '-' : String(value)
    }
    const glTable = (rows, { totals = false } = {}) => (
        <table className='ux-table jx-gl'>
            <thead>
                <tr>
                    {GL_COLUMNS.map((column) => <th key={column.key} className={column.number ? 'is-number' : undefined}>{column.label}</th>)}
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                {rows.map((row, idx) => {
                    const route = sourceRoute(row)
                    return (
                        <tr key={row.rowId || `${row._id}-${idx}`} className={`is-link${row.reversedAt ? ' is-reversed' : ''}`} onClick={() => setGlDetailRow(row)}>
                            {GL_COLUMNS.map((column, cIndex) => (
                                <td key={column.key} data-label={column.label} className={column.number ? 'is-number' : column.key === 'desc' ? 'jx-desc' : undefined}>
                                    {cIndex === 0 ? <button type='button' className='ux-row-button'>{glCell(column, row)}</button> : glCell(column, row)}
                                </td>
                            ))}
                            <td data-label='Actions' onClick={(e) => e.stopPropagation()}>
                                <div className='jx-row-actions'>
                                    <Button small onClick={() => setGlDetailRow(row)}>Open entry</Button>
                                    {route ? <Button small onClick={() => handleGoToSource(row)}><IoOpenOutline /> Open in {sourceModule[route]}</Button> : null}
                                    {row.canReverse && mayPost ? <Button small variant='danger' onClick={() => handleReverseGlRow(row)}><IoArrowUndoOutline /> Reverse entry</Button> : null}
                                </div>
                            </td>
                        </tr>
                    )
                })}
            </tbody>
            {totals && rows.length ? (
                <tfoot>
                    <tr>
                        <td><strong>Totals</strong></td>
                        <td colSpan={costs.on ? 11 : 10}>{plural(rows.length, 'line', 'lines')}</td>
                        <td className='is-number'><strong>{fmtGlAmt(rows.reduce((s, r) => s + (r.debit || 0), 0))}</strong></td>
                        <td className='is-number'><strong>{fmtGlAmt(rows.reduce((s, r) => s + (r.credit || 0), 0))}</strong></td>
                        <td colSpan={4} />
                    </tr>
                </tfoot>
            ) : null}
        </table>
    )

    // ---- Panels and questions ----
    const drillPanel = () => {
        if (!drillDown) return null
        const rows = rawLedger[drillDown.glCode] || []
        const filtered = drillDown.side === 'net' ? rows : rows.filter((r) => r._side === drillDown.side)
        const sideLabel = drillDown.side === 'net' ? 'Debits and credits' : drillDown.side === 'debit' ? 'Debits only' : 'Credits only'
        const summary = { Account: `${drillDown.glCode} ${drillDown.accountName}`, Side: sideLabel }
        const compInfo = { name: companyRecord?.name || 'Enterprise', logoUrl: centralCompany?.logoUrl || null }
        const dRange = { startDate: fromDate, endDate: toDate }
        const balanceHint = drillDown.balance
            ? `Balance: debit ${fmtGlAmt(drillDown.balance.debit)}, credit ${fmtGlAmt(drillDown.balance.credit)}, net ${fmtGlAmt(drillDown.balance.net)}.`
            : ''
        return (
            <SlideOver wide title={`Ledger lines for ${drillDown.glCode} ${drillDown.accountName}`} subtitle={`${sideLabel}, ${fromDate} to ${toDate}`} onClose={() => setDrillDown(null)}>
                <div className='jx-buttons'>
                    <Button onClick={() => exportGlToExcel(tagged(filtered), compInfo, dRange, summary, `Ledger_${drillDown.glCode}`)} disabled={!filtered.length}><IoDownloadOutline /> Download Excel</Button>
                    <Button onClick={() => exportGlToPDF(tagged(filtered), compInfo, dRange, summary, `Ledger_${drillDown.glCode}`)} disabled={!filtered.length}><IoDocumentTextOutline /> Download PDF</Button>
                </div>
                {isDrillDownLoading ? <Loading label='Loading the ledger lines' /> : filtered.length ? (
                    <Card flush>
                        <Paged rows={filtered} label='ledger lines' size={50} sizes={[200]} resetKey={`${drillDown.glCode}|${drillDown.side}`}>{(page) => glTable(page, { totals: false })}</Paged>
                        <p className='jx-sum-line'>{`${plural(filtered.length, 'line', 'lines')}: debit ${fmtGlAmt(filtered.reduce((s, r) => s + (r.debit || 0), 0))}, credit ${fmtGlAmt(filtered.reduce((s, r) => s + (r.credit || 0), 0))}.`}</p>
                    </Card>
                ) : (
                    <Empty title='No ledger lines for this account in these dates'>
                        {balanceHint || null}
                        {drillDown.openingBaseClosingDate ? ` This balance may include opening values from the closing saved on ${drillDown.openingBaseClosingDate}.` : ' A figure here can come from the opening balance carried in from before the From date. Set an earlier From date to see those lines.'}
                    </Empty>
                )}
            </SlideOver>
        )
    }

    const glDetailPanel = () => {
        if (!glDetailRow) return null
        const row = glDetailRow
        const route = sourceRoute(row)
        const fields = [
            ['Posting date', row.postingDate],
            ['Created', fmtGlDate(row.createdAt)],
            ['Document no', row.documentNo],
            ['Reference', row.reference],
            ['Description', row.desc],
            ['Source module', row.source || 'Journal'],
            ['Source record', row.sourceId],
            ['Document type', row.documentType],
            ['Entry type', row.entryType],
            ['Handled by', who(row.handlerId)],
            ['Account code', row.accountCode],
            ['Account name', row.accountName],
            ['Account type', row.accountType],
            ...(costs.on ? [['Cost lines', costs.words(row.costLines) || 'Not tagged']] : []),
            ['Balancing account code', row.balAccountCode],
            ['Balancing account type', row.balAccountType],
            ['Debit', fmtGlAmt(row.debit)],
            ['Credit', fmtGlAmt(row.credit)],
            ['Journal batch', row.journalBatchId],
            ['Reversed', row.reversedAt ? fmtGlDate(row.reversedAt) : 'Not reversed'],
            ['Reverses entry', row.reversesEntryId],
        ]
        return (
            <SlideOver
                title={`Ledger entry ${row.documentNo || row.reference || ''}`.trim()}
                subtitle={[row.postingDate, row.accountCode ? `account ${row.accountCode}` : ''].filter(Boolean).join(', ')}
                onClose={() => setGlDetailRow(null)}
                footer={(
                    <>
                        {route && row.source !== 'Journal' ? <Button onClick={() => handleGoToSource(row)}><IoOpenOutline /> Open in {sourceModule[route]}</Button> : null}
                        {row.canReverse && mayPost ? <Button variant='danger' onClick={() => handleReverseGlRow(row)} disabled={glReversing}><IoArrowUndoOutline /> {glReversing ? 'Reversing...' : 'Reverse entry'}</Button> : null}
                    </>
                )}
            >
                {row.reversedAt ? <Notice tone='warn' title='This entry was reversed'>{`An offsetting entry was posted on ${fmtGlDate(row.reversedAt)}. Nothing was edited or deleted.`}</Notice> : null}
                {!GL_SOURCE_ROUTE_MAP[row.source] && row.source && row.source !== 'Journal' ? <p className='ux-note'>This module has no page that opens one record, so everything known about the entry is shown here.</p> : null}
                <dl className='jx-detail'>
                    {fields.map(([label, value]) => (
                        <div key={label}><dt>{label}</dt><dd>{value === null || value === undefined || value === '' ? '-' : String(value)}</dd></div>
                    ))}
                </dl>
            </SlideOver>
        )
    }

    const reverseDialog = reverseAsk ? (
        <Dialog
            title='Reverse this entry?'
            onClose={() => setReverseAsk(null)}
            footer={<><Button onClick={() => setReverseAsk(null)}>Keep it</Button><Button variant='danger' disabled={glReversing} onClick={() => { const row = reverseAsk; setReverseAsk(null); handleReverseGlRow(row, true) }}>{reverseAsk.journalBatchId ? 'Reverse the whole batch' : 'Reverse entry'}</Button></>}
        >
            <p>{reverseAsk.journalBatchId
                ? 'This posting is part of a linked journal batch. Reversing it reverses every posting in that batch together.'
                : 'This posts a new offsetting entry. Nothing is edited or deleted.'}</p>
        </Dialog>
    ) : null

    const accountPanel = showCOAModal ? (
        <SlideOver
            title={editAcc ? `Edit account ${editAcc['g/l code']}` : 'New account'}
            subtitle='Category and statement follow the section the account sits in.'
            onClose={() => setShowCOAModal(false)}
            footer={<><Button onClick={() => setShowCOAModal(false)}>Cancel</Button><Button variant='primary' onClick={handleSaveCOA} disabled={isSaving}>{isSaving ? 'Saving...' : 'Save account'}</Button></>}
        >
            <div className='jx-fields'>
                <Field label='Section' wide>
                    <select value={coaForm.parentSectionId} onChange={handleParentSectionChange}>
                        <option value=''>Choose the section</option>
                        {coaData.map((sec) => <option key={sec._id} value={sec._id}>{sec['g/l code']} {sec.name}</option>)}
                    </select>
                </Field>
                <Field label='G/L code' hint='Picking a section suggests the next free code.'>
                    <input type='number' value={twoDp(coaForm['g/l code'])} onChange={(e) => setCoaForm({ ...coaForm, 'g/l code': e.target.value })} />
                </Field>
                <Field label='Account name'>
                    <input type='text' value={coaForm.name} onChange={(e) => setCoaForm({ ...coaForm, name: e.target.value })} placeholder='For example, Office supplies' />
                </Field>
                <Field label='Category'>
                    <select value={coaForm.category} disabled onChange={(e) => setCoaForm({ ...coaForm, category: e.target.value })}>
                        {['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'].map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                </Field>
                <Field label='Statement'>
                    <select value={coaForm.type} disabled onChange={(e) => setCoaForm({ ...coaForm, type: e.target.value })}>
                        <option value='Balance Sheet'>Balance Sheet</option>
                        <option value='Income Statement'>Income Statement</option>
                    </select>
                </Field>
                {vatOn && costSection(coaData.find((sec) => sec._id === coaForm.parentSectionId)?.name) ? (
                    <VatSelect value={coaForm.vatType} first='Usual for expenses' onChange={(vatType) => setCoaForm({ ...coaForm, vatType })} hint='What an expense or bill line in this account starts with. Settings, VAT shows the same choice.' />
                ) : null}
            </div>
        </SlideOver>
    ) : null

    const deleteDialog = deleteAsk ? (() => {
        const { acc, checking, lines, failed } = deleteAsk
        const name = `${acc.name} (${acc['g/l code']})`
        if (checking) return <Dialog title={`Delete ${name}?`} onClose={() => setDeleteAsk(null)}><Loading label='Checking the ledger for lines on this account' rows={1} /></Dialog>
        if (failed) {
            return (
                <Dialog title='The ledger could not be checked' onClose={() => setDeleteAsk(null)} footer={<><Button onClick={() => setDeleteAsk(null)}>Close</Button><Button variant='primary' onClick={() => handleDeleteCOA(acc)}>Check again</Button></>}>
                    <p>{`Nothing was deleted. ${failed}`}</p>
                </Dialog>
            )
        }
        if (lines > 0) {
            return (
                <Dialog title={`${name} has ledger lines`} onClose={() => setDeleteAsk(null)} footer={<><Button onClick={() => setDeleteAsk(null)}>Close</Button><Button variant='primary' onClick={() => { setDeleteAsk(null); handleOpenCOAModal(acc) }}><IoCreateOutline /> Edit the account instead</Button></>}>
                    <p>{`${plural(lines, 'ledger line uses', 'ledger lines use')} this account, so it stays for the audit trail. Rename it, or move its balance to another account with a journal entry.`}</p>
                </Dialog>
            )
        }
        return (
            <Dialog title={`Delete ${name}?`} onClose={() => setDeleteAsk(null)} footer={<><Button onClick={() => setDeleteAsk(null)}>Keep it</Button><Button variant='danger' disabled={isSaving} onClick={() => handleDeleteCOA(acc, true)}><IoTrashOutline /> Delete account</Button></>}>
                <p>No ledger line uses this account. Check it is not chosen in Account links before deleting it, or postings that use that link will be refused.</p>
            </Dialog>
        )
    })() : null

    const mappingSelect = (value, onChange, label) => (
        <Field label={label} key={label}>
            <select value={value || ''} disabled={!isAdmin} onChange={(e) => onChange(e.target.value)}>
                <option value=''>Choose a G/L account</option>
                {leafAccountOptions.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
            </select>
        </Field>
    )
    const mappingList = (title, rows = [], onChange, field = 'accountCode') => (
        <Card title={title} key={title} flush>
            {rows.length ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Item</th><th>G/L account</th></tr></thead>
                        <tbody>
                            {rows.map((row, index) => (
                                <tr key={`${title}-${row.key}-${index}`}>
                                    <td data-label='Item'>{row.label || row.key}</td>
                                    <td data-label='G/L account'>
                                        <select className='ux-input' aria-label={`G/L account for ${row.label || row.key}`} value={row[field] || ''} disabled={!isAdmin} onChange={(e) => onChange(index, e.target.value)}>
                                            <option value=''>Choose a G/L account</option>
                                            {leafAccountOptions.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
                                        </select>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </TableRoom>
            ) : <p className='ux-note jx-pad'>Nothing set up here yet. Items appear once they exist in Settings.</p>}
        </Card>
    )
    const linksPanel = () => {
        if (!showMappingsModal) return null
        const modules = accountingMappings?.modules || {}
        const group = (title, items) => (
            <Card title={title} key={title}>
                <div className='jx-fields'>{items.map(([moduleName, field, label]) => mappingSelect(modules[moduleName]?.[field], (value) => updateMappingField(moduleName, field, value), label))}</div>
            </Card>
        )
        return (
            <SlideOver
                wide
                title='Account links'
                subtitle='The G/L accounts each part of the business posts to. Links you leave alone stay as they are.'
                onClose={() => { if (!isMappingsSaving) setShowMappingsModal(false) }}
                footer={isAdmin
                    ? <><Button onClick={() => setShowMappingsModal(false)} disabled={isMappingsSaving}>Cancel</Button><Button variant='primary' onClick={handleSaveAccountingMappings} disabled={isMappingsSaving}>{isMappingsSaving ? 'Saving...' : 'Save links'}</Button></>
                    : <Button onClick={() => setShowMappingsModal(false)}>Close</Button>}
            >
                {!isAdmin ? <Notice title='Only an admin can change these links'>You can see which account each item posts to.</Notice> : null}
                <div className='jx-stack'>
                    {group('Orders', [['orders', 'revenueAccount', 'Revenue account'], ['orders', 'receivableAccount', 'Receivable account']])}
                    {group('Inventory and costing', [['inventory', 'inventoryAccount', 'Inventory account'], ['inventory', 'payableAccount', 'Inventory payable'], ['inventory', 'costOfSalesAccount', 'Cost of sales'], ['inventory', 'adjustmentAccount', 'Adjustment account'], ['inventory', 'shortageReceivableAccount', 'Shortage receivable']])}
                    {group('Purchases', [['purchase', 'directExpenseAccount', 'Default purchase account'], ['purchase', 'payableAccount', 'Purchase payable']])}
                    {mappingList('Purchase categories', modules.purchase?.categoryMappings || [], (index, value) => updateMappingListField('purchase', 'categoryMappings', index, 'accountCode', value))}
                    {mappingList('Expense categories', modules.expenses?.categoryMappings || [], (index, value) => updateMappingListField('expenses', 'categoryMappings', index, 'accountCode', value))}
                    {group('Sales and recovery', [['sales', 'productRevenueAccount', 'Product revenue'], ['sales', 'serviceRevenueAccount', 'Service revenue'], ['sales', 'employeeReceivableAccount', 'Employee receivable'], ['sales', 'salaryPayableAccount', 'Salary payable']])}
                    {mappingList('Sales points', modules.sales?.salesPointMappings || [], (index, value) => updateMappingListField('sales', 'salesPointMappings', index, 'revenueAccount', value), 'revenueAccount')}
                    {stays ? group('Accommodation', [['accommodations', 'revenueAccount', 'Default revenue'], ['accommodations', 'receivableAccount', 'Receivable account']]) : null}
                    {stays ? mappingList('Accommodation rooms', modules.accommodations?.roomMappings || [], (index, value) => updateMappingListField('accommodations', 'roomMappings', index, 'revenueAccount', value), 'revenueAccount') : null}
                    {lets ? group('Rentals', [['rentals', 'revenueAccount', 'Default revenue'], ['rentals', 'receivableAccount', 'Receivable account']]) : null}
                    {lets ? mappingList('Rental spaces', modules.rentals?.spaceMappings || [], (index, value) => updateMappingListField('rentals', 'spaceMappings', index, 'revenueAccount', value), 'revenueAccount') : null}
                    {group('Payroll', [['payroll', 'salaryExpenseAccount', 'Salary expense'], ['payroll', 'salaryPayableAccount', 'Salary payable'], ['payroll', 'employeeReceivableAccount', 'Employee receivable'], ['payroll', 'penaltyIncomeAccount', 'Penalty income']])}
                    {mappingList('Payment methods', modules.paymentMethods || [], (index, value) => {
                        setAccountingMappings((prev) => {
                            const list = [...(prev?.modules?.paymentMethods || [])]
                            list[index] = { ...list[index], accountCode: value }
                            return { ...prev, modules: { ...(prev?.modules || {}), paymentMethods: list } }
                        })
                    })}
                </div>
            </SlideOver>
        )
    }

    const journalPanel = () => {
        if (!showJournalModal) return null
        const postingTotals = journalForm.postings.map(journalPostingTotals)
        const anyImbalanced = postingTotals.some((t) => t.totalDebit !== t.totalCredit)
        const anyZero = postingTotals.some((t) => t.totalDebit === 0)
        const isBatch = journalForm.postings.length > 1
        const leaves = flattenedAccounts.filter((a) => a.headerType === 'leaf')
        return (
            <SlideOver
                wide
                title={isBatch ? `New journal batch, ${journalForm.postings.length} postings` : 'New journal entry'}
                subtitle={isBatch ? 'Each posting balances on its own. Reversing any one later reverses the whole batch together.' : 'Debits must equal credits before it can be posted.'}
                onClose={() => setShowJournalModal(false)}
                footer={(
                    <>
                        <Button onClick={() => setShowJournalModal(false)}>Close and keep what I typed</Button>
                        <Button onClick={handleAddPosting}><IoAdd /> Add another posting</Button>
                        <Button variant='primary' onClick={handleSaveJournal} disabled={isSaving || anyImbalanced || anyZero}>
                            {isSaving ? 'Posting...' : isBatch ? `Post ${journalForm.postings.length} postings` : 'Post journal entry'}
                        </Button>
                    </>
                )}
            >
                {journalForm.postings.map((posting, postingIdx) => {
                    const { totalDebit: tDebit, totalCredit: tCredit } = postingTotals[postingIdx]
                    const off = tDebit !== tCredit
                    return (
                        <section className='jx-posting' key={postingIdx}>
                            {isBatch ? (
                                <div className='jx-posting-head'>
                                    <strong>{`Posting ${postingIdx + 1}`}</strong>
                                    <Button small variant='quiet' onClick={() => handleRemovePosting(postingIdx)} disabled={journalForm.postings.length <= 1}><IoTrashOutline /> Remove this posting</Button>
                                </div>
                            ) : null}
                            <div className='jx-fields'>
                                <Field label='Posting date'>
                                    <input type='date' value={posting.postingDate} onChange={(e) => handlePostingFieldChange(postingIdx, 'postingDate', e.target.value)} />
                                </Field>
                                <Field label='Reference' hint='Optional'>
                                    <input type='text' value={posting.reference} onChange={(e) => handlePostingFieldChange(postingIdx, 'reference', e.target.value)} />
                                </Field>
                                <Field label='Description' wide>
                                    <input type='text' value={posting.notes} onChange={(e) => handlePostingFieldChange(postingIdx, 'notes', e.target.value)} placeholder='What the entry is for' />
                                </Field>
                            </div>
                            <TableRoom>
                                <table className='ux-table jx-lines'>
                                    <thead><tr><th>Account</th>{costs.on ? <th>Cost lines</th> : null}<th className='is-number'>Debit</th><th className='is-number'>Credit</th><th aria-label='Remove a line' /></tr></thead>
                                    <tbody>
                                        {posting.lines.map((line, lineIdx) => (
                                            <tr key={lineIdx}>
                                                <td data-label='Account'>
                                                    <select className='ux-input' aria-label={`Account on line ${lineIdx + 1}`} value={line.accountCode} onChange={(e) => handleJournalLineChange(postingIdx, lineIdx, 'accountCode', e.target.value)}>
                                                        <option value=''>Choose an account</option>
                                                        {leaves.map((a) => <option key={a['g/l code']} value={a['g/l code']}>{a['g/l code']} {a.name}</option>)}
                                                    </select>
                                                </td>
                                                {costs.on ? <td data-label='Cost lines'><CostLinePicker cell costs={costs} value={line.costLines} account={line.accountCode} label={`line ${lineIdx + 1}`} onChange={(costLines) => handleJournalLineChange(postingIdx, lineIdx, 'costLines', costLines)} /></td> : null}
                                                <td data-label='Debit' className='is-number'>
                                                    <input className='ux-input' aria-label={`Debit on line ${lineIdx + 1}`} type='number' min='0' value={line.debit || ''} placeholder='0.00' onChange={(e) => handleJournalLineChange(postingIdx, lineIdx, 'debit', e.target.value)} />
                                                </td>
                                                <td data-label='Credit' className='is-number'>
                                                    <input className='ux-input' aria-label={`Credit on line ${lineIdx + 1}`} type='number' min='0' value={line.credit || ''} placeholder='0.00' onChange={(e) => handleJournalLineChange(postingIdx, lineIdx, 'credit', e.target.value)} />
                                                </td>
                                                <td data-label='Remove'>
                                                    <Button small variant='quiet' iconOnly aria-label={`Remove line ${lineIdx + 1}`} title={posting.lines.length <= 2 ? 'An entry needs at least two lines' : 'Remove this line'} onClick={() => handleRemoveJournalLine(postingIdx, lineIdx)} disabled={posting.lines.length <= 2}><IoTrashOutline /></Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                            <div className='jx-posting-foot'>
                                <Button small onClick={() => handleAddJournalLine(postingIdx)}><IoAdd /> Add a line</Button>
                                <span className={`jx-balance${off ? ' is-off' : tDebit ? ' is-even' : ''}`} role='status'>
                                    {`Debits ${tDebit.toFixed(2)}, credits ${tCredit.toFixed(2)}`}
                                    {off ? `. Difference ${Math.abs(tDebit - tCredit).toFixed(2)}` : tDebit ? '. Balanced' : '. Enter the amounts'}
                                </span>
                            </div>
                        </section>
                    )
                })}
            </SlideOver>
        )
    }

    const importErrorsDialog = journalImportErrors ? (
        <Dialog wide title='Import refused, nothing was posted' onClose={() => setJournalImportErrors(null)} footer={<><Button onClick={handleExportJournalTemplate}><IoDownloadOutline /> Download a fresh template</Button><Button variant='primary' onClick={() => setJournalImportErrors(null)}>Close</Button></>}>
            <p>Fix every issue below in the spreadsheet and import it again. No posting is made while any error remains.</p>
            <ul className='jx-errors'>{journalImportErrors.map((err, idx) => <li key={idx}>{err}</li>)}</ul>
        </Dialog>
    ) : null

    const analysisPanel = () => {
        if (!imbalanceAnalysis) return null
        const { difference, openingGap, periodGap, closingGap, unbalancedDocs = [], affectedAccounts = [], findings = [], totalD, totalC, categoryTotals = {} } = imbalanceAnalysis
        const even = (n) => Math.abs(n || 0) < 0.01
        return (
            <SlideOver wide title='Trial balance check' subtitle={`${fromDate} to ${toDate}. ${even(difference) ? 'Debits and credits balance.' : 'Debits and credits do not balance.'}`} onClose={() => setImbalanceAnalysis(null)}>
                <div className='ux-stats jx-stats'>
                    <Stat label='Total debits' value={money(totalD)} />
                    <Stat label='Total credits' value={money(totalC)} />
                    <Stat label='Difference' value={money(difference)} tone={even(difference) ? 'good' : 'bad'} />
                </div>
                <Card title='Where the difference sits' description='Opening is what was carried in, period is what moved in these dates, closing is the two together.'>
                    <div className='ux-stats jx-stats'>
                        <Stat label='Opening gap' value={money(openingGap)} tone={even(openingGap) ? '' : 'bad'} />
                        <Stat label='Period gap' value={money(periodGap)} tone={even(periodGap) ? '' : 'bad'} />
                        <Stat label='Closing gap' value={money(closingGap)} tone={even(closingGap) ? '' : 'bad'} />
                    </div>
                    {Object.keys(categoryTotals).length ? (
                        <div className='ux-stats jx-stats'>
                            {Object.entries(categoryTotals).map(([cat, val]) => <Stat key={cat} label={`${cat}, net`} value={money(val)} />)}
                        </div>
                    ) : null}
                </Card>
                {findings.length ? (
                    <Card title='What the check found'>
                        <ul className='jx-findings'>
                            {findings.map((finding, index) => (
                                <li key={`${finding.type}-${index}`}>
                                    <Tag tone={finding.severity === 'high' ? 'bad' : 'warn'}>{finding.type}</Tag>
                                    <p>{finding.message}</p>
                                    {finding.evidence ? <p className='ux-note'>{finding.evidence}</p> : null}
                                </li>
                            ))}
                        </ul>
                    </Card>
                ) : null}
                {affectedAccounts.length ? (
                    <Card flush title='Accounts with the largest balances' description='If every document below balances, the gap is likely in an opening balance, a bank roll-up, or a posting missing its other side. Open an account to see its lines.'>
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Account</th><th>Category</th><th className='is-number'>Opening</th><th className='is-number'>Period</th><th className='is-number'>Closing</th></tr></thead>
                                <tbody>
                                    {affectedAccounts.map((account) => (
                                        <tr key={account.code} className='is-link' onClick={() => handleOpenDrillDown({ 'g/l code': account.code, name: account.name }, 'net')}>
                                            <td data-label='Account'><button type='button' className='ux-row-button'>{`${account.code} ${account.name || ''}`}</button></td>
                                            <td data-label='Category'>{account.category}</td>
                                            <td data-label='Opening' className='is-number'>{money(account.opening)}</td>
                                            <td data-label='Period' className='is-number'>{money(account.period)}</td>
                                            <td data-label='Closing' className='is-number'>{money(account.closing)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    </Card>
                ) : null}
                {unbalancedDocs.length ? (
                    <Card flush title={`Documents that do not balance (${unbalancedDocs.length})`} actions={<Button small onClick={() => exportToPDF('TB')}><IoDocumentTextOutline /> Download trial balance PDF</Button>}>
                        <Paged rows={unbalancedDocs} label='documents' size={20}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Document</th><th>Date</th><th className='is-number'>Debits</th><th className='is-number'>Credits</th><th className='is-number'>Gap</th><th>Likely cause</th></tr></thead>
                                <tbody>
                                    {page.map((doc, idx) => (
                                        <tr key={`${doc.id}-${idx}`}>
                                            <td data-label='Document'><strong>{doc.id}</strong><br /><span className='ux-note'>{doc.rows?.[0]?.source || ''}</span></td>
                                            <td data-label='Date'>{doc.rows?.[0]?.date ? new Date(doc.rows[0].date).toLocaleDateString() : '-'}</td>
                                            <td data-label='Debits' className='is-number'>{money(doc.d || doc.debit)}</td>
                                            <td data-label='Credits' className='is-number'>{money(doc.c || doc.credit)}</td>
                                            <td data-label='Gap' className='is-number jx-bad'>{money(doc.gap || ((doc.d || 0) - (doc.c || 0)))}</td>
                                            <td data-label='Likely cause'>{doc.likelyCause || 'Look for a missing opposite line, or an account link that is not set.'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}</Paged>
                    </Card>
                ) : (
                    <Notice tone='good' title='Every document balances' action={<Button onClick={() => exportToPDF('TB')}><IoDocumentTextOutline /> Download trial balance PDF</Button>}>
                        Each document in the ledger has equal debits and credits. A gap left in the trial balance most likely comes from an opening balance or an account outside the chart.
                    </Notice>
                )}
            </SlideOver>
        )
    }

    // ---- Month-end closings ----
    const statusTag = (status) => <Tag tone={status === 'locked' ? 'bad' : status === 'confirmed' ? 'good' : 'warn'}>{status || 'draft'}</Tag>
    const payrollNotice = payrollGap ? (
        <Notice
            tone='warn'
            title='Payroll is not in the accounts yet'
            action={(
                <div className='jx-buttons'>
                    {payrollGap.period && linkTo('payroll', { month: payrollGap.period }, 'Journals') ? <Button variant='primary' small onClick={linkTo('payroll', { month: payrollGap.period }, 'Journals')}>Open that month in Payroll</Button> : null}
                    <Button small onClick={() => setPayrollGap(null)}>Dismiss</Button>
                </div>
            )}
        >
            {payrollGap.text}
        </Notice>
    ) : null

    const closingsPanel = () => {
        if (!showClosingsModal) return null
        const summarize = (closing) => {
            const rows = Object.values(closing?.balances || {}).filter((row) => !row?.rollupDetail)
            const debit = rows.reduce((sum, row) => sum + Number(row?.debit || 0), 0)
            const credit = rows.reduce((sum, row) => sum + Number(row?.credit || 0), 0)
            return { debit, credit, net: debit - credit, accounts: rows.length, ledgers: Object.keys(closing?.rawLedger || {}).length }
        }
        return (
            <SlideOver wide title='Monthly closings' subtitle='Each saved month-end snapshot. Confirm and lock finished months, rebuild draft months when records change.' onClose={() => setShowClosingsModal(false)}>
                {payrollNotice}
                <div className='jx-buttons'>
                    <Button onClick={loadMonthlyClosings} disabled={isClosingLoading}><IoRefresh /> Load again</Button>
                    {mayPost ? <Button variant='primary' onClick={() => handleBuildMissingMonthlyClosings(false)} disabled={isClosingAction}>Build missing months</Button> : null}
                    {mayPost ? <Button onClick={() => handleBuildMissingMonthlyClosings(true)} disabled={isClosingAction} title='Also stores the ledger lines inside each closing. Heavier, useful for months under audit.'>Build missing months with ledgers</Button> : null}
                </div>
                {isClosingLoading ? <Loading label='Loading the monthly closings' /> : monthlyClosings.length ? (
                    <Card flush>
                        <Paged rows={monthlyClosings} label='monthly closings' size={12} keepAs='closings'>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Month end</th><th>Status</th><th>Worked out from</th><th className='is-number'>Debit</th><th className='is-number'>Credit</th><th className='is-number'>Net</th><th>Saved</th><th>Actions</th></tr></thead>
                                <tbody>
                                    {page.map((closing) => {
                                        const s = summarize(closing)
                                        const locked = closing.status === 'locked'
                                        return (
                                            <tr key={closing.closingDate}>
                                                <td data-label='Month end'>{closing.closingDate}</td>
                                                <td data-label='Status'>{statusTag(closing.status)}</td>
                                                <td data-label='Worked out from'>{`${closing.computedFrom || 'not recorded'} to ${closing.computedTo || 'not recorded'}`}</td>
                                                <td data-label='Debit' className='is-number'>{money(s.debit)}</td>
                                                <td data-label='Credit' className='is-number'>{money(s.credit)}</td>
                                                <td data-label='Net' className={`is-number ${Math.abs(s.net) < 0.01 ? 'jx-good' : 'jx-bad'}`}>{money(s.net)}</td>
                                                <td data-label='Saved'>{`${plural(s.accounts, 'account', 'accounts')}, ${s.ledgers ? plural(s.ledgers, 'ledger group', 'ledger groups') : 'no ledger lines'}`}</td>
                                                <td data-label='Actions'>
                                                    <div className='jx-row-actions'>
                                                        <Button small onClick={() => { setLastClosingDetails(closing); setShowClosingDetailsModal(true) }}>Open balances</Button>
                                                        {mayPost && closing.status !== 'confirmed' && !locked ? <Button small onClick={() => handleSetClosingStatus('confirmed', closing.closingDate)} disabled={isClosingAction}>Confirm</Button> : null}
                                                        {mayPost && !locked ? <Button small variant='danger' onClick={() => handleSetClosingStatus('locked', closing.closingDate)} disabled={isClosingAction}>Lock</Button> : null}
                                                        {mayPost && !locked ? <Button small onClick={() => handleRecomputeClosing(closing.closingDate, false)} disabled={isClosingAction}>Rebuild</Button> : null}
                                                        {mayPost && !locked ? <Button small onClick={() => handleRecomputeClosing(closing.closingDate, true)} disabled={isClosingAction}>Rebuild with ledgers</Button> : null}
                                                        <Button small variant='quiet' onClick={() => handleViewAudit(closing.closingDate)}>Audit trail</Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}</Paged>
                    </Card>
                ) : (
                    <Empty title='No monthly closings built yet'>
                        {mayPost ? <Button small variant='primary' onClick={() => handleBuildMissingMonthlyClosings(false)} disabled={isClosingAction}>Build missing months</Button> : 'Someone with Journals access can build them.'}
                    </Empty>
                )}
            </SlideOver>
        )
    }

    const closingDetailsDialog = () => {
        if (!showClosingDetailsModal || !lastClosingDetails) return null
        const rows = Object.entries(lastClosingDetails.balances || {})
            .map(([code, values]) => ({
                code,
                name: flattenedAccounts.find((item) => String(item['g/l code']) === String(code))?.name || `Account ${code}`,
                debit: Number(values?.debit || 0),
                credit: Number(values?.credit || 0),
            }))
            .sort((first, second) => Number(first.code) - Number(second.code))
        return (
            <Dialog wide title={`Closing of ${lastClosingDetails.closingDate}`} onClose={() => setShowClosingDetailsModal(false)} footer={<Button onClick={() => setShowClosingDetailsModal(false)}>Close</Button>}>
                <div className='ux-stats jx-stats'>
                    <Stat label='Status' value={lastClosingDetails.status || 'draft'} />
                    <Stat label='Worked out from' value={lastClosingDetails.computedFrom || 'not recorded'} />
                    <Stat label='Worked out to' value={lastClosingDetails.computedTo || 'not recorded'} />
                    <Stat label='Accounts saved' value={String(rows.length)} />
                </div>
                {rows.length ? (
                    <Paged rows={rows} label='accounts' size={20}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>G/L code</th><th>Account</th><th className='is-number'>Debit</th><th className='is-number'>Credit</th></tr></thead>
                            <tbody>
                                {page.map((row) => (
                                    <tr key={`closing-${row.code}`}>
                                        <td data-label='G/L code'>{row.code}</td>
                                        <td data-label='Account'>{row.name}</td>
                                        <td data-label='Debit' className='is-number'>{money(row.debit)}</td>
                                        <td data-label='Credit' className='is-number'>{money(row.credit)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title='No balances were saved for this closing' />}
            </Dialog>
        )
    }

    const queueDialog = showPendingModal ? (
        <Dialog wide title='Recheck queue' onClose={() => setShowPendingModal(false)} footer={<><Button onClick={() => setShowPendingModal(false)}>Close</Button>{mayPost && pendingClosings.length ? <Button variant='primary' onClick={() => handleTriggerPendingRecomputes(false)} disabled={isClosingAction}>Run the recheck queue</Button> : null}</>}>
            <p className='ux-note'>Closings that late or backdated records may have changed, waiting to be rebuilt.</p>
            {isClosingLoading ? <Loading label='Loading the queue' rows={2} /> : pendingClosings.length ? (
                <Paged rows={pendingClosings} label='queued closings' size={20}>{(page) => (
                    <table className='ux-table'>
                        <thead><tr><th>Closing date</th><th>Status</th><th>Actions</th></tr></thead>
                        <tbody>
                            {page.map((p) => (
                                <tr key={p.closingDate}>
                                    <td data-label='Closing date'>{p.closingDate}</td>
                                    <td data-label='Status'>{statusTag(p.status)}</td>
                                    <td data-label='Actions'>
                                        <div className='jx-row-actions'>
                                            {mayPost ? <Button small onClick={() => handleProcessPendingItem(p.closingDate)} disabled={isClosingAction}>Rebuild now</Button> : null}
                                            <Button small variant='quiet' onClick={() => handleViewAudit(p.closingDate)}>Audit trail</Button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}</Paged>
            ) : <Empty title='Nothing is waiting'>No closing needs rebuilding.</Empty>}
        </Dialog>
    ) : null

    const auditDialog = showAuditModal ? (
        <Dialog wide title='Closing audit trail' onClose={() => setShowAuditModal(false)} footer={<Button onClick={() => setShowAuditModal(false)}>Close</Button>}>
            {isClosingLoading ? <Loading label='Loading the audit trail' rows={2} /> : auditEntries.length ? (
                <ul className='jx-audit'>
                    {auditEntries.map((a, idx) => (
                        <li key={a._id || idx}>
                            <strong>{a.action}</strong>
                            <span>{`${who(a.actor?.id) || 'System'}, ${a.when ? new Date(a.when).toLocaleString() : 'time not recorded'}`}</span>
                            {a.details ? <code>{JSON.stringify(a.details)}</code> : null}
                        </li>
                    ))}
                </ul>
            ) : <Empty title='Nothing recorded for this closing yet' />}
        </Dialog>
    ) : null

    const initDialog = initProgress ? (
        <Dialog title='Setting up the default chart of accounts' onClose={initProgress.done ? () => setInitProgress(null) : undefined} footer={initProgress.done ? <Button variant='primary' onClick={() => setInitProgress(null)}>Close</Button> : null}>
            <ol className='jx-steps'>
                {initProgress.steps.map((s, i) => (
                    <li key={i} className={`is-${s.status}`}>
                        <span aria-hidden='true'>{s.status === 'success' ? '\u2713' : s.status === 'error' ? '\u2717' : '\u2026'}</span>
                        {String(s.label).replace(/^\u2714\s*/, '')}
                    </li>
                ))}
            </ol>
            {!initProgress.done ? <div className='jx-progress is-moving'><i /></div> : null}
            {initProgress.done && !initProgress.error ? <Notice tone='good' title='Done'>{initProgress.summary}</Notice> : null}
            {initProgress.done && initProgress.error ? <Notice tone='bad' title='It did not finish'>{initProgress.error}</Notice> : null}
        </Dialog>
    ) : null

    const confirmDialog = confirmModal ? (
        <Dialog
            title={confirmModal.title || 'Are you sure?'}
            onClose={() => setConfirmModal(null)}
            footer={<><Button onClick={() => setConfirmModal(null)}>Cancel</Button><Button variant='danger' onClick={() => { const { onConfirm } = confirmModal; setConfirmModal(null); onConfirm?.() }}>Continue</Button></>}
        >
            <p>{confirmModal.message}</p>
        </Dialog>
    ) : null

    // Which month-end tools this person may run, so the help lists only those.
    const toolAllowed = {
        'Confirm closing': mayPost, 'Lock closing': mayPost, 'Rebuild closing': mayPost,
        'Build monthly closings': mayPost, 'Build monthly closings with ledgers': mayPost,
        'Open monthly closings': true, 'Find late changes': mayPost, 'Open the recheck queue': true,
        'Run the recheck queue': mayPost, 'Run the queue, locked months too': isAdmin,
        'Populate GL backlog': isAdmin, 'Migrate old desktop data': Boolean(window.electronAPI?.isElectron && companyRecord?.access === 'admin'),
    }
    const backlog = glBacklogOperationId ? (() => {
        const total = glBacklogDisplay?.total || 0
        const completed = glBacklogDisplay?.completed || 0
        const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0
        const isDone = glBacklogDisplay?.status && glBacklogDisplay.status !== 'in-progress'
        // The phase is the collection name; spaced out for reading only.
        const phaseLabel = glBacklogDisplay?.currentPhase ? String(glBacklogDisplay.currentPhase).replace(/([a-z])([A-Z])/g, '$1 $2') : null
        return (
            <div className='jx-backlog' role='status'>
                <p>
                    {glBacklogDisplay
                        ? `${isDone ? 'Finished' : 'Running'}${phaseLabel && !isDone ? `, working on ${phaseLabel}` : ''}: ${completed} of ${total || '?'} processed (${percent}%). ${glBacklogDisplay.posted || 0} posted, ${glBacklogDisplay.alreadyPresent || 0} already there, ${glBacklogDisplay.skipped || 0} skipped${glBacklogDisplay.errors?.length ? `, ${glBacklogDisplay.errors.length} errors` : ''}.`
                        : 'Connecting to the run...'}
                </p>
                <div className='jx-progress'><i style={{ width: `${percent}%` }} className={isDone ? 'is-done' : ''} /></div>
                {!isDone ? (
                    <div className='jx-buttons'>
                        <Button small onClick={handleCancelBacklog} disabled={glBacklogDisplay?.cancelRequested === true} title='Stops once the record being posted now is finished, never halfway through one.'>{glBacklogDisplay?.cancelRequested ? 'Stopping...' : 'Stop after this record'}</Button>
                        <Button small variant='danger' onClick={confirmForceStopBacklog} title='Frees the controls now. The record being posted still finishes safely in the background.'>Force stop</Button>
                    </div>
                ) : null}
            </div>
        )
    })() : null

    const closingTools = (
        <Card
            className='jx-closing'
            title='Month-end closing and ledger tools'
            description={isClosingLoading ? 'Checking the last monthly closing...' : `Last closing: ${lastClosing ? `${lastClosing.closingDate}, ${lastClosing.status || 'draft'}` : 'none built yet'}.`}
            actions={<Button small aria-expanded={closingToolbarOpen} onClick={() => setClosingToolbarOpen((v) => !v)}>{closingToolbarOpen ? <IoChevronDown /> : <IoChevronForward />} {closingToolbarOpen ? 'Hide the tools' : 'Show the tools'}</Button>}
        >
            {closingToolbarOpen || backlog || payrollGap ? (
                <>
                    {payrollNotice}
                    {closingToolbarOpen ? (
                        <>
                            {accountingSnapshotMeta?.openingStatus && accountingSnapshotMeta.openingStatus !== 'ready' ? (
                                <Notice tone='warn' title='Opening balances need monthly closings' action={mayPost ? <Button small variant='primary' onClick={() => handleBuildMissingMonthlyClosings(false)} disabled={isClosingAction}>Build monthly closings</Button> : null}>
                                    {accountingSnapshotMeta.openingMessage || 'Build the missing months so opening balances load from saved closings.'}
                                </Notice>
                            ) : accountingSnapshotMeta?.openingStatus === 'ready' ? (
                                <p className='ux-note'>{`Opening balances come from the closing of ${accountingSnapshotMeta.openingSource?.closingDate || accountingSnapshotMeta.fromClosing || 'a saved month'}.`}</p>
                            ) : null}
                            <div className='jx-tools'>
                                {lastClosing ? <Button onClick={handleViewClosing} disabled={isClosingLoading}>Open the last closing</Button> : null}
                                {mayPost && lastClosing && lastClosing.status !== 'confirmed' ? <Button onClick={() => handleSetClosingStatus('confirmed')} disabled={isClosingAction} title={getActionHelp('Confirm closing')}>Confirm closing</Button> : null}
                                {mayPost && lastClosing && lastClosing.status !== 'locked' ? <Button variant='danger' onClick={() => handleSetClosingStatus('locked')} disabled={isClosingAction} title={getActionHelp('Lock closing')}>Lock closing</Button> : null}
                                {mayPost && lastClosing ? <Button onClick={() => handleRecomputeClosing()} disabled={isClosingAction} title={getActionHelp('Rebuild closing')}>Rebuild closing</Button> : null}
                                {mayPost ? <Button variant='primary' onClick={() => handleBuildMissingMonthlyClosings(false)} disabled={isClosingAction} title={getActionHelp('Build monthly closings')}>Build monthly closings</Button> : null}
                                {mayPost ? <Button onClick={() => handleBuildMissingMonthlyClosings(true)} disabled={isClosingAction} title={getActionHelp('Build monthly closings with ledgers')}>Build monthly closings with ledgers</Button> : null}
                                <Button onClick={handleOpenClosingsModal} disabled={isClosingAction} title={getActionHelp('Open monthly closings')}>Open monthly closings</Button>
                                {mayPost ? <Button onClick={() => handleDetectAffectedClosings()} disabled={isClosingAction} title={getActionHelp('Find late changes')}>Find late changes</Button> : null}
                                <Button onClick={handleOpenPendingModal} disabled={isClosingAction} title={getActionHelp('Open the recheck queue')}>Open the recheck queue</Button>
                                {mayPost ? <Button onClick={() => handleTriggerPendingRecomputes(false)} disabled={isClosingAction} title={getActionHelp('Run the recheck queue')}>Run the recheck queue</Button> : null}
                                {isAdmin ? <Button variant='danger' onClick={() => handleTriggerPendingRecomputes(true)} disabled={isClosingAction} title={getActionHelp('Run the queue, locked months too')}>Run the queue, locked months too</Button> : null}
                                {isAdmin ? <Button variant='danger' onClick={handlePopulateGeneralLedgerBacklog} disabled={isClosingAction || !!glBacklogOperationId} title={getActionHelp('Populate GL backlog')}>{glBacklogOperationId ? 'Backlog running...' : 'Populate GL backlog'}</Button> : null}
                                {/* Desktop build only, for the workspace's own super admin. An
                                    online workspace never went through that version gap. */}
                                {toolAllowed['Migrate old desktop data'] ? <Button variant='danger' onClick={handleMigrateOldDesktopData} disabled={isClosingAction || !!glBacklogOperationId} title={getActionHelp('Migrate old desktop data')}>{glBacklogOperationId ? 'Migration running...' : 'Migrate old desktop data'}</Button> : null}
                            </div>
                        </>
                    ) : null}
                    {backlog}
                    {closingToolbarOpen ? (
                        <details className='jx-help'>
                            <summary>What each tool does</summary>
                            <dl>
                                {closingActionHelp.filter((item) => toolAllowed[item.label]).map((item) => (
                                    <div key={item.label}><dt>{item.label}</dt><dd>{item.title}</dd></div>
                                ))}
                            </dl>
                        </details>
                    ) : null}
                </>
            ) : null}
        </Card>
    )

    // ---- The Chart of Accounts tab ----
    const coaSort = { key: sortConfig.key, down: sortConfig.direction === 'desc' }
    const setCoaSort = (next) => setSortConfig({ key: next.key, direction: next.down ? 'desc' : 'asc' })
    const sectionCodes = coaData.map((root) => root['g/l code'])
    const coaNarrowed = searchTerm || filterCategory !== 'All' || filterType !== 'All'
    const coaTab = () => {
        if (!coaData.length) {
            if (coaFailed) return <Card><LoadFailed onRetry={loadCOA}>The chart of accounts could not be loaded.</LoadFailed></Card>
            if (isLoading || !company) return <Card><Loading label='Loading the chart of accounts' rows={6} /></Card>
            return (
                <Card>
                    <Empty title='No chart of accounts yet'>
                        {isAdmin ? <Button small variant='primary' onClick={handleInitializeCOA} disabled={isSaving}><IoLibraryOutline /> Set up the default accounts</Button> : 'Ask an admin to set up the chart of accounts.'}
                    </Empty>
                </Card>
            )
        }
        return (
            <>
                <div className='ux-toolbar'>
                    <SearchBox label='Search by account name or G/L code' value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                    <Field label='Category'>
                        <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
                            <option value='All'>All categories</option>
                            {['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'].map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </Field>
                    <Field label='Statement'>
                        <select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                            <option value='All'>Both statements</option>
                            <option value='Balance Sheet'>Balance Sheet</option>
                            <option value='Income Statement'>Income Statement</option>
                        </select>
                    </Field>
                    {dateFields}
                    <Button variant='quiet' onClick={() => setCollapsedHeaders(collapsedHeaders.size ? new Set() : new Set(sectionCodes))}>{collapsedHeaders.size ? 'Open every section' : 'Fold every section'}</Button>
                    {coaNarrowed ? <Button variant='quiet' onClick={() => { setSearchTerm(''); setFilterCategory('All'); setFilterType('All') }}>Clear</Button> : null}
                    <span className='ux-count' role='status'>{plural(flattenedAccounts.length, 'row', 'rows')}</span>
                </div>
                {balancesFailed ? (
                    <Notice tone='bad' title='The balances could not be loaded' action={<Button small onClick={() => { setBalancesFailed(''); hydrateFullAccountingSnapshot(true).catch((error) => setBalancesFailed(error.message || 'Try again.')) }}>Try again</Button>}>{balancesFailed}</Notice>
                ) : null}
                <Card flush>
                    {flattenedAccounts.length ? (
                        <Paged rows={flattenedAccounts} label='accounts' size={50} sizes={[200]} keepAs='coa' resetKey={`${searchTerm}|${filterCategory}|${filterType}|${sortConfig.key}${sortConfig.direction}`}>{(page) => (
                            <table className='ux-table jx-coa'>
                                <thead>
                                    <tr>
                                        <SortHeading column={{ key: 'g/l code', label: 'G/L code' }} sort={coaSort} onSort={setCoaSort} />
                                        <SortHeading column={{ key: 'name', label: 'Account' }} sort={coaSort} onSort={setCoaSort} />
                                        <SortHeading column={{ key: 'category', label: 'Category' }} sort={coaSort} onSort={setCoaSort} />
                                        <th>Statement</th>
                                        <th className='is-number'>Opening balance</th>
                                        <th className='is-number'>Debit</th>
                                        <th className='is-number'>Credit</th>
                                        <th className='is-number'>Period net</th>
                                        <th className='is-number'>Closing net</th>
                                        <th>Section</th>
                                        {vatOn ? <th>VAT</th> : null}
                                        {isAdmin ? <th>Actions</th> : null}
                                    </tr>
                                </thead>
                                <tbody>
                                    {page.map((acc, idx) => {
                                        const range = acc.headerType !== 'leaf'
                                        const folded = collapsedHeaders.has(acc['g/l code'])
                                        const amount = (value, side, title) => (
                                            <button type='button' className={`jx-amount${value < 0 ? ' is-neg' : ''}`} title={title} onClick={() => handleOpenDrillDown(acc, side)}>{figure(value)}</button>
                                        )
                                        return (
                                            <tr key={`${acc['g/l code']}-${idx}`} className={`jx-${acc.headerType}${acc.rollupDetail ? ' jx-rollup' : ''}`}>
                                                <td data-label='G/L code' className='jx-code'>{acc['g/l code']}</td>
                                                <td data-label='Account' className='jx-name'><div className='jx-name-in'>
                                                    {range ? (
                                                        <button type='button' className='jx-fold' aria-expanded={!folded} onClick={() => toggleHeader(acc['g/l code'])}>
                                                            {folded ? <IoChevronForward aria-hidden='true' /> : <IoChevronDown aria-hidden='true' />} {acc.name}
                                                        </button>
                                                    ) : <span>{acc.name}</span>}
                                                    {acc.rollupDetail ? <Tag>{`under ${acc.rollupParentName || 'Bank'}`}</Tag> : null}
                                                    {acc.rollupParent ? <Tag tone='info'>bank total</Tag> : null}
                                                </div></td>
                                                <td data-label='Category'>{acc.category}</td>
                                                <td data-label='Statement'>{acc.type}</td>
                                                <td data-label='Opening balance' className='is-number'>{figure(acc.openingBalance || 0)}</td>
                                                <td data-label='Debit' className='is-number'>{amount(acc.debitBalance, 'debit', 'Show the debit lines')}</td>
                                                <td data-label='Credit' className='is-number'>{amount(acc.creditBalance, 'credit', 'Show the credit lines')}</td>
                                                <td data-label='Period net' className='is-number'>{amount(acc.periodNetBalance || 0, 'net', 'Show the lines in these dates')}</td>
                                                <td data-label='Closing net' className='is-number'>{amount(acc.netBalance, 'net', 'Show the lines behind the closing balance')}</td>
                                                <td data-label='Section'>{acc.rollupDetail ? (acc.rollupParentName || 'Bank') : acc.parentSection}</td>
                                                {vatOn ? <td data-label='VAT'>{acc.headerType === 'leaf' && !acc.rollupDetail && costSection(acc.parentSection) ? VAT_SHORT[acc.vatType] || 'Usual for expenses' : ''}</td> : null}
                                                {isAdmin ? (
                                                    <td data-label='Actions'>
                                                        {acc.headerType === 'header' ? null : (
                                                            <div className='jx-row-actions'>
                                                                <Button small onClick={() => handleOpenCOAModal(acc)}><IoCreateOutline /> Edit</Button>
                                                                <Button small variant='quiet' onClick={() => handleDeleteCOA(acc)}><IoTrashOutline /> Delete</Button>
                                                            </div>
                                                        )}
                                                    </td>
                                                ) : null}
                                            </tr>
                                        )
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td><strong>Totals</strong></td>
                                        <td colSpan={3}>{`Of the ${plural(shownLeaves.length, 'posting account', 'posting accounts')} shown`}</td>
                                        <td className='is-number'><strong>{figure(shownTotals.opening)}</strong></td>
                                        <td className='is-number'><strong>{figure(shownTotals.debit)}</strong></td>
                                        <td className='is-number'><strong>{figure(shownTotals.credit)}</strong></td>
                                        <td className='is-number'><strong>{figure(shownTotals.period)}</strong></td>
                                        <td className='is-number'>
                                            <button type='button' className='jx-amount' onClick={analyzeImbalances} title='Check where the trial balance does not balance'><strong>{figure(shownTotals.net)}</strong> <IoAnalyticsOutline aria-hidden='true' /></button>
                                        </td>
                                        <td colSpan={(isAdmin ? 2 : 1) + (vatOn ? 1 : 0)} />
                                    </tr>
                                </tfoot>
                            </table>
                        )}</Paged>
                    ) : (
                        <Empty title='No account matches'>
                            <Button small onClick={() => { setSearchTerm(''); setFilterCategory('All'); setFilterType('All'); setCollapsedHeaders(new Set()) }}>Clear the search and filters</Button>
                        </Empty>
                    )}
                </Card>
            </>
        )
    }

    // ---- The General Ledger and journals tab ----
    const glNarrowed = Object.values(draftGlFilters).some(Boolean)
    const clearGlFilters = () => {
        setDraftGlFilters(emptyGlFilters)
        setGlFilters(emptyGlFilters)
        loadGeneralLedger(0, emptyGlFilters, draftFromDate, draftToDate)
    }
    const glTab = () => {
        const totalPages = Math.max(1, Math.ceil(glTotalCount / glPageSize))
        const jump = () => {
            const target = Math.min(Math.max(1, Number(glJumpToPage) || 1), totalPages)
            loadGeneralLedger(target - 1)
            setGlJumpToPage('')
        }
        const textFilters = [['documentType', 'Document type'], ['entryType', 'Entry type'], ['handlerId', 'Handled by (login or ID)'], ['reference', 'Reference'], ['notes', 'Description'], ['documentNo', 'Document no']]
        return (
            <>
                <div className='ux-toolbar'>
                    {dateFields}
                    <Button aria-expanded={glFiltersOpen} onClick={() => setGlFiltersOpen(!glFiltersOpen)}><IoFunnelOutline /> Filters{glNarrowed ? ' (on)' : ''}</Button>
                    {glNarrowed ? <Button variant='quiet' onClick={clearGlFilters}>Clear filters</Button> : null}
                    <Button onClick={() => applyGlFilters()} disabled={glLoading}><IoRefresh /> Load again</Button>
                    <span className='ux-count' role='status'>{glLoading ? 'Loading...' : displayedGlRows.length !== glRows.length ? `${displayedGlRows.length} of ${glRows.length} on this page match` : plural(glTotalCount, 'ledger line', 'ledger lines')}</span>
                </div>
                {glFiltersOpen ? (
                    <div className='ux-filters jx-filters'>
                        <Field label='Source'>
                            <select value={draftGlFilters.sourceCollection} onChange={(e) => setDraftGlFilters((prev) => ({ ...prev, sourceCollection: e.target.value }))}>
                                <option value=''>All sources</option>
                                <option value='__journal__'>Journal entries made by hand</option>
                                <option value='Orders'>Orders</option>
                                {stays ? <option value='Accommodations'>Accommodations</option> : null}
                                {lets ? <option value='Rentals'>Rentals</option> : null}
                                <option value='Expenses'>Expenses</option>
                                <option value='Sales'>{staffDebt ? 'Sales (debt and recovery)' : 'Sales days'}</option>
                                <option value='InventoryTransactions'>Inventory (purchases, production, transfers, reconciliation)</option>
                                <option value='FixedAssets'>Fixed assets</option>
                                <option value='AssetDepreciations'>Asset depreciation</option>
                                <option value='AssetDisposals'>Asset disposals</option>
                                <option value='SalesInvoices'>Sales invoices</option>
                                <option value='CustomerPayments'>Customer payments</option>
                                <option value='VendorBills'>Vendor bills</option>
                                <option value='VendorPayments'>Vendor payments</option>
                                {staffDebt ? <option value='POSSessions'>POS session shortages</option> : null}
                                {(enabledModules || []).includes('folios') ? <option value='FolioLines'>Folios</option> : null}
                                {(enabledModules || []).includes('returns') ? <option value='Returns'>Refunds on returns</option> : null}
                                {(enabledModules || []).includes('returns') ? <option value='Vouchers'>Voucher sales</option> : null}
                                {(enabledModules || []).includes('front-office') ? <option value='Reservations'>Reservation deposits and fees</option> : null}
                                {(enabledModules || []).includes('landed-cost') ? <option value='LandedCosts'>Landed costs</option> : null}
                                {(enabledModules || []).includes('delivery-runs') ? <option value='DeliveryRuns'>Delivery run shortages</option> : null}
                                {(enabledModules || []).includes('sites') ? <option value='SitePlant'>Plant charged to sites</option> : null}
                                {(enabledModules || []).includes('grants') ? <option value='GrantReceipts'>Grant money received</option> : null}
                                {(enabledModules || []).includes('grants') ? <option value='GrantReleases'>Grant money moved to income</option> : null}
                                {(enabledModules || []).includes('grants') ? <option value='Distributions'>Cash given to beneficiaries</option> : null}
                                {(enabledModules || []).includes('fleet') ? <option value='Trips'>Trips and drivers&rsquo; cash</option> : null}
                                {(enabledModules || []).includes('fleet') ? <option value='FuelLogs'>Fuel logs</option> : null}
                                {(enabledModules || []).includes('manufacturing') ? <option value='WorkOrders'>Work orders</option> : null}
                                {(enabledModules || []).includes('farm') ? <option value='Cycles'>Farm cycles</option> : null}
                                {(enabledModules || []).includes('farm') ? <option value='LivestockEvents'>Livestock register</option> : null}
                                {staffDebt ? <option value='Employees'>Employee debt recovery</option> : null}
                            </select>
                        </Field>
                        <Field label='Account'>
                            <select value={draftGlFilters.accountCode} onChange={(e) => setDraftGlFilters((prev) => ({ ...prev, accountCode: e.target.value }))}>
                                <option value=''>All accounts</option>
                                {flattenedAccounts.filter((a) => a.headerType === 'leaf').map((a) => <option key={a['g/l code']} value={a['g/l code']}>{a['g/l code']} {a.name}</option>)}
                            </select>
                        </Field>
                        {costs.on && !costs.failed ? (
                            <Field label='Cost line'>
                                <select value={draftGlFilters.costLine || ''} onChange={(e) => setDraftGlFilters((prev) => ({ ...prev, costLine: e.target.value }))}>
                                    <option value=''>All cost lines</option>
                                    {costs.types.map((type) => <optgroup key={type._id} label={type.name}>{costs.lines.filter((l) => l.typeId === type._id).map((l) => <option key={l._id} value={l._id}>{costs.nameOf(l._id)}</option>)}</optgroup>)}
                                </select>
                            </Field>
                        ) : null}
                        <Field label='Reversed'>
                            <select value={draftGlFilters.reversed} onChange={(e) => setDraftGlFilters((prev) => ({ ...prev, reversed: e.target.value }))}>
                                <option value=''>Either</option>
                                <option value='reversed'>Reversed only</option>
                                <option value='not-reversed'>Not reversed only</option>
                            </select>
                        </Field>
                        {textFilters.map(([field, label]) => (
                            <Field label={label} key={field}>
                                <input type='text' value={draftGlFilters[field]} onChange={(e) => setDraftGlFilters((prev) => ({ ...prev, [field]: e.target.value }))} />
                            </Field>
                        ))}
                        <div className='jx-filter-buttons'>
                            <Button variant='primary' onClick={() => applyGlFilters()} disabled={glLoading}>Apply filters</Button>
                            <Button onClick={clearGlFilters}>Clear filters</Button>
                        </div>
                        <p className='ux-note jx-wide'>Changes narrow the lines on this page at once. Apply filters fetches every matching line from the server.</p>
                    </div>
                ) : null}
                <Card flush>
                    {glFailed && !glRows.length ? <LoadFailed onRetry={() => loadGeneralLedger(glPage)}>{glFailed}</LoadFailed>
                        : glLoading && !glRows.length ? <Loading label='Loading the general ledger' rows={6} />
                            : displayedGlRows.length ? (
                                <>
                                    <TableRoom>{glTable(displayedGlRows)}</TableRoom>
                                    <div className='jx-pager'>
                                        <Pager
                                            label='ledger lines'
                                            page={glPage + 1}
                                            pages={totalPages}
                                            from={glTotalCount ? glPage * glPageSize + 1 : 0}
                                            to={glPage * glPageSize + glRows.length}
                                            total={glTotalCount}
                                            size={glPageSize}
                                            sizes={[25, 50, 100, 200]}
                                            busy={glLoading}
                                            onPage={(n) => loadGeneralLedger(n - 1)}
                                            onSize={(n) => { setGlPageSize(n); setGlPage(0) }}
                                        />
                                        {totalPages > 1 ? (
                                            <form className='jx-jump' onSubmit={(e) => { e.preventDefault(); jump() }}>
                                                <Field label='Go to page'>
                                                    <input type='number' min={1} max={totalPages} value={twoDp(glJumpToPage)} onChange={(e) => setGlJumpToPage(e.target.value)} />
                                                </Field>
                                                <Button type='submit' small disabled={glLoading}>Go</Button>
                                            </form>
                                        ) : null}
                                    </div>
                                </>
                            ) : (
                                <Empty title={glRows.length ? 'No line on this page matches the filters' : 'No ledger lines in these dates'}>
                                    {glNarrowed ? <Button small onClick={clearGlFilters}>Clear filters</Button> : null}
                                    {!glNarrowed ? 'Set an earlier From date to see older lines. ' : null}
                                    {!glNarrowed && mayPost ? <Button small variant='primary' onClick={() => setShowJournalModal(true)}><IoAdd /> New journal entry</Button> : null}
                                </Empty>
                            )}
                </Card>
            </>
        )
    }

    // ---- The Reports tab ----
    const reportLoading = isBalancesLoading && reportRangeKey !== `${fromDate}|${toDate}`
    const reportTitle = reportType === 'PL' ? 'Profit and loss' : reportType === 'BS' ? 'Balance sheet' : 'Trial balance'
    const ledgerAmount = (row, value, side = 'net') => (
        <button type='button' className='jx-amount' onClick={() => row?.code && handleOpenDrillDown({ 'g/l code': row.code, name: row.name }, side)} title={`Show the ledger lines for ${row?.name || 'this account'}`}>{money(value)}</button>
    )
    const statementSection = (title, rows, side, total) => (
        <tbody key={title}>
            <tr className='jx-section-row'><th colSpan={3} scope='colgroup'>{title}</th></tr>
            {rows.length ? rows.map((row) => (
                <tr key={`${title}-${row.code}`}>
                    <td data-label='G/L code' className='jx-code'>{row.code}</td>
                    <td data-label='Account'>{row.name}</td>
                    <td data-label='Amount' className='is-number'>{ledgerAmount(row, row.amount, side)}</td>
                </tr>
            )) : <tr><td colSpan={3} className='ux-note'>Nothing posted here in these dates.</td></tr>}
            {total ? <tr className='jx-subtotal'><td /><td>{total[0]}</td><td className='is-number'>{money(total[1])}</td></tr> : null}
        </tbody>
    )
    const resultRow = (label, value) => (
        <tbody key={label}><tr className={`jx-result${value < 0 ? ' is-neg' : ''}`}><td /><td>{label}</td><td className='is-number'>{money(value)}</td></tr></tbody>
    )
    const reportsTab = () => {
        const { profitLoss, trialBalance, balanceSheet } = reportData
        return (
            <>
                <div className='ux-toolbar'>{dateFields}</div>
                <Tabs label='Report' items={[{ key: 'PL', label: 'Profit and loss' }, { key: 'TB', label: 'Trial balance' }, { key: 'BS', label: 'Balance sheet' }]} value={reportType} onChange={setReportType} />
                <Card
                    flush
                    title={reportTitle}
                    description={reportType === 'BS' ? `As at ${toDate}` : `${fromDate} to ${toDate}`}
                    actions={<><Button onClick={() => exportToExcel()}><IoDownloadOutline /> Download Excel</Button><Button variant='primary' onClick={() => exportToPDF()}><IoDocumentTextOutline /> Download PDF</Button></>}
                >
                    {balancesFailed && !reportRangeKey ? <LoadFailed onRetry={() => { setBalancesFailed(''); hydrateFullAccountingSnapshot(true).catch((error) => setBalancesFailed(error.message || 'Try again.')) }}>{balancesFailed}</LoadFailed>
                        : reportLoading ? <Loading label={`Working out the ${reportTitle.toLowerCase()}`} rows={6} />
                            : reportType === 'TB' ? (
                                trialBalance.rows.length ? (
                                    <Paged rows={trialBalance.rows} label='accounts' size={50} sizes={[200]} keepAs='tb' resetKey={`${fromDate}|${toDate}`}>{(page) => (
                                        <table className='ux-table'>
                                            <thead><tr><th>G/L code</th><th>Account</th><th className='is-number'>Opening balance</th><th className='is-number'>Debit</th><th className='is-number'>Credit</th><th className='is-number'>Period net</th><th className='is-number'>Closing net</th></tr></thead>
                                            <tbody>
                                                {page.map((row) => (
                                                    <tr key={row.code}>
                                                        <td data-label='G/L code' className='jx-code'>{row.code}</td>
                                                        <td data-label='Account'>{row.name}</td>
                                                        <td data-label='Opening balance' className='is-number'>{money(row.openingBalance)}</td>
                                                        <td data-label='Debit' className='is-number'>{ledgerAmount(row, row.debit, 'debit')}</td>
                                                        <td data-label='Credit' className='is-number'>{ledgerAmount(row, row.credit, 'credit')}</td>
                                                        <td data-label='Period net' className='is-number'>{ledgerAmount(row, row.periodNet || 0, 'net')}</td>
                                                        <td data-label='Closing net' className='is-number'>{ledgerAmount(row, row.net, 'net')}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                            <tfoot>
                                                <tr>
                                                    <td><strong>Totals</strong></td>
                                                    <td />
                                                    <td className='is-number'><strong>{money(trialBalance.totals.openingBalance)}</strong></td>
                                                    <td className='is-number'><strong>{money(trialBalance.totals.debit)}</strong></td>
                                                    <td className='is-number'><strong>{money(trialBalance.totals.credit)}</strong></td>
                                                    <td className='is-number'><strong>{money(trialBalance.totals.periodNet)}</strong></td>
                                                    <td className='is-number'><strong>{money(trialBalance.totals.net)}</strong></td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    )}</Paged>
                                ) : <Empty title='Nothing posted in these dates'>Set an earlier From date, or post through the modules or a journal entry.</Empty>
                            ) : (
                                <TableRoom>
                                    <table className='ux-table jx-statement'>
                                        <thead><tr><th>G/L code</th><th>Account</th><th className='is-number'>Amount</th></tr></thead>
                                        {reportType === 'PL' ? [
                                            statementSection('Revenue', profitLoss.revenue, 'credit', ['Total revenue', profitLoss.totals.revenue]),
                                            statementSection('Cost of sales', profitLoss.costOfSales, 'debit', ['Total cost of sales', profitLoss.totals.costOfSales]),
                                            expected.show ? <tbody key='expected'><tr title={EXPECTED_HELP}><td /><td data-label='Account'>{EXPECTED_LABEL} in it, from goods with no vendor invoice yet</td><td data-label='Amount' className='is-number'>{money(expected.between(fromDate, toDate).sales)}</td></tr></tbody> : null,
                                            resultRow('Gross profit', profitLoss.totals.grossProfit),
                                            statementSection('Expenses', profitLoss.expenses, 'debit', ['Total operating expenses', profitLoss.totals.expenses]),
                                            expected.assets ? <tbody key='expected-depreciation'><tr><td /><td data-label='Account'>{EXPECTED_DEPRECIATION}</td><td data-label='Amount' className='is-number'>{money(expected.between(fromDate, toDate).depreciation)}</td></tr></tbody> : null,
                                            resultRow('Net income (loss)', profitLoss.totals.netIncome),
                                        ] : [
                                            statementSection('Assets', balanceSheet.assets, 'debit', ['Total assets', balanceSheet.totals.assets]),
                                            statementSection('Liabilities', balanceSheet.liabilities, 'credit', ['Total liabilities', balanceSheet.totals.liabilities]),
                                            statementSection('Equity', balanceSheet.equity, 'credit', ['Total equity', balanceSheet.totals.equity]),
                                            resultRow('Total liabilities and equity', balanceSheet.totals.liabilitiesAndEquity),
                                        ]}
                                    </table>
                                </TableRoom>
                            )}
                </Card>
            </>
        )
    }

    // ---- Figures at the top, per tab ----
    const { profitLoss: pl, balanceSheet: bs, trialBalance: tb } = reportData
    const stats = activeTab === 'COA' ? (
        <div className='ux-stats'>
            <Stat label='Debits in these dates' value={money(allTotals.debit)} loading={balancesWaiting} />
            <Stat label='Credits in these dates' value={money(allTotals.credit)} loading={balancesWaiting} />
            <Stat label='Trial balance' value={balanced ? 'Balanced' : money(allTotals.net)} tone={balanced ? 'good' : 'bad'} loading={balancesWaiting} note={balanced ? 'Closing debits equal credits' : 'Closing debits and credits differ'} onOpen={analyzeImbalances} openLabel='Check the trial balance' />
            <Stat label='Posting accounts' value={postingAccountCount.toLocaleString()} note={plural(coaData.length, 'section', 'sections')} />
        </div>
    ) : activeTab === 'REPORTS' ? (
        reportType === 'PL' ? (
            <div className='ux-stats'>
                <Stat label='Revenue' value={money(pl.totals.revenue)} loading={reportLoading} />
                <Stat label='Gross profit' value={money(pl.totals.grossProfit)} loading={reportLoading} tone={pl.totals.grossProfit < 0 ? 'bad' : ''} />
                <Stat label='Operating expenses' value={money(pl.totals.expenses)} loading={reportLoading} />
                <Stat label='Net income' value={money(pl.totals.netIncome)} loading={reportLoading} tone={pl.totals.netIncome < 0 ? 'bad' : 'good'} />
            </div>
        ) : reportType === 'BS' ? (
            <div className='ux-stats'>
                <Stat label='Assets' value={money(bs.totals.assets)} loading={reportLoading} />
                <Stat label='Liabilities' value={money(bs.totals.liabilities)} loading={reportLoading} />
                <Stat label='Equity' value={money(bs.totals.equity)} loading={reportLoading} />
                <Stat label='Liabilities and equity' value={money(bs.totals.liabilitiesAndEquity)} loading={reportLoading} tone={Math.abs((bs.totals.assets || 0) - (bs.totals.liabilitiesAndEquity || 0)) < 0.01 ? 'good' : 'bad'} note={Math.abs((bs.totals.assets || 0) - (bs.totals.liabilitiesAndEquity || 0)) < 0.01 ? 'Equal to assets' : `Differs from assets by ${money((bs.totals.assets || 0) - (bs.totals.liabilitiesAndEquity || 0))}`} />
            </div>
        ) : (
            <div className='ux-stats'>
                <Stat label='Debits' value={money(tb.totals.debit)} loading={reportLoading} />
                <Stat label='Credits' value={money(tb.totals.credit)} loading={reportLoading} />
                <Stat label='Closing net' value={money(tb.totals.net)} loading={reportLoading} tone={Math.abs(tb.totals.net || 0) < 0.01 ? 'good' : 'bad'} onOpen={analyzeImbalances} openLabel='Check the trial balance' />
                <Stat label='Accounts' value={String(tb.rows.length)} loading={reportLoading} />
            </div>
        )
    ) : null

    const headActions = activeTab === 'COA' ? (
        <>
            <Button onClick={() => { loadCOA(); hydrateFullAccountingSnapshot(true).catch((error) => setBalancesFailed(error.message || 'Try again.')) }} disabled={isLoading || isBalancesLoading} title='Load the accounts and balances from the server again'><IoRefresh /> {isLoading || isBalancesLoading ? 'Loading...' : 'Load again'}</Button>
            <Button variant='quiet' onClick={handleClearCache} title='Forget the copy saved on this device and load everything fresh'>Clear saved copy</Button>
            <Button onClick={() => exportToExcel('TB')}><IoDownloadOutline /> Trial balance to Excel</Button>
            <Button onClick={() => exportToPDF('TB')}><IoDocumentTextOutline /> Trial balance PDF</Button>
            <Button onClick={loadAccountingMappings} disabled={isMappingsLoading}><IoLinkOutline /> {isMappingsLoading ? 'Opening...' : 'Account links'}</Button>
            {isAdmin ? <Button onClick={handleInitializeCOA} disabled={isSaving} title='Adds any default section or account that is missing. Accounts you already have stay as they are.'><IoLibraryOutline /> Add missing default accounts</Button> : null}
            {isAdmin ? <Button variant='primary' onClick={() => handleOpenCOAModal()}><IoAdd /> New account</Button> : null}
        </>
    ) : activeTab === 'JOURNALS' ? (
        <>
            <Button onClick={() => handleExportGl('excel')} disabled={glExporting} title='Every line matching the dates and filters'><IoDownloadOutline /> {glExporting ? 'Exporting...' : 'Ledger to Excel'}</Button>
            <Button onClick={() => handleExportGl('pdf')} disabled={glExporting} title='Every line matching the dates and filters'><IoDocumentTextOutline /> {glExporting ? 'Exporting...' : 'Ledger PDF'}</Button>
            <Button onClick={handleExportJournalTemplate} title='A spreadsheet to fill in and import, with the list of valid accounts'><IoDownloadOutline /> Download journal template</Button>
            {mayPost ? <Button onClick={() => journalImportFileRef.current?.click()} disabled={journalImporting} title='Every row is checked before anything is posted'><IoCloudUploadOutline /> {journalImporting ? 'Importing...' : 'Import journal entries'}</Button> : null}
            {mayPost ? <Button variant='primary' onClick={() => setShowJournalModal(true)}><IoAdd /> {journalForm.postings.some((p) => p.lines.some((l) => l.accountCode || Number(l.debit) || Number(l.credit))) ? 'Go back to the journal entry' : 'New journal entry'}</Button> : null}
        </>
    ) : null

    return (
        <main className='ux journalsx'>
            <SectionHead
                title='Journals and chart of accounts'
                description={activeTab === 'JOURNALS'
                    ? `Every line posted to the general ledger, ${fromDate} to ${toDate}.`
                    : activeTab === 'VAT' ? 'VAT charged, claimed back and owed each month, ready to file.' : `Balances from ${fromDate} to ${toDate}.${(isLoading || isBalancesLoading) && coaData.length ? ' Updating the balances...' : ''}`}
                actions={cameFrom ? <><Button onClick={goBack}><IoArrowBack /> Back to {cameFrom}</Button>{headActions}</> : headActions}
            />
            {stats}
            {activeTab === 'VAT' ? null : closingTools}
            <Tabs label='Accounting sections' items={[{ key: 'COA', label: 'Chart of accounts' }, { key: 'JOURNALS', label: 'General ledger and journals' }, { key: 'REPORTS', label: 'Reports' }, { key: 'VAT', label: 'VAT' }]} value={activeTab} onChange={setActiveTab} />
            {activeTab === 'COA' ? coaTab() : activeTab === 'JOURNALS' ? glTab() : activeTab === 'VAT' ? <VatReturn minDate={vatMinDate} onSetUp={openVatSetUp} /> : reportsTab()}

            <input ref={journalImportFileRef} type='file' accept='.xlsx,.xls' hidden onChange={handleImportJournalFile} />
            {accountPanel}
            {deleteDialog}
            {linksPanel()}
            {journalPanel()}
            {importErrorsDialog}
            {drillPanel()}
            {glDetailPanel()}
            {reverseDialog}
            {analysisPanel()}
            {closingsPanel()}
            {closingDetailsDialog()}
            {queueDialog}
            {auditDialog}
            {initDialog}
            {confirmDialog}
        </main>
    )
}

export default withPlace(Journals)
