import { useState, useMemo, useContext, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { IoArrowDown, IoArrowUp, IoDownloadOutline } from 'react-icons/io5';
import ContextProvider from '../../Resources/ContextProvider';
import { exportReceiptsTableToPDF, exportSummaryMatrixToPDF } from './pdfUtils';
import { generateExcel } from '../../utils/exportUtils';
import { currentDayWindow } from '../../Resources/viewWindow';
import { receiptsForViewer } from '../../Resources/openSessionSales';
import { localDate } from '../../Resources/paymentReceipts';
import { loadReconciliation, totalsOf, describeVerdicts } from '../../Resources/reconciliationData';
import { linesInWords, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt';
import { Button, Check, Dialog, Empty, Field, Loading, Notice, Paged, PickMany, SlideOver, Stat, Switch } from '../Shared/ui/kit';
import { count, money } from './dashboardFigures';
import { ApplyFilters, useDraft } from '../Shared/ui/draft';
import './DashView.css';
import './PaymentReceiptsModal.css';

// Debts and recoveries have no place where staff are not charged; what was
// short does, and stays listed for the days it happened on either way.
const reconFigures = (staffDebt, totals) => [
  ['Received', 'received'],
  ...(staffDebt.on ? [['Debts', 'debts'], ['Shortages', 'shortages']] : []),
  ...(!staffDebt.on || totals?.shortfall ? [['Short, put to accounts', 'shortfall']] : []),
  ...(staffDebt.on ? [['Recovered', 'recovered'], ['Remaining', 'remaining']] : [['Left unpaid by guests', 'debts'], ['Paid since', 'recovered']]),
].filter(([, key]) => staffDebt.on || !['debts', 'recovered'].includes(key) || totals?.debts);

// The day a row belongs to. Most rows carry a plain date; a row without a
// readable one is kept in the list instead of stopping the whole window.
const dayOfRow = (value) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(String(value || ''))) return String(value).slice(0, 10);
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : '';
};
const dateText = (value) => { const date = new Date(value); return value && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : 'No date'; };
const unique = (rows, key) => Array.from(new Set(rows.map((row) => row[key])));
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
// A session is known by its number in the reports and by its start in the
// orders, so either finds it.
const sessionOf = (row) => row.sessionNo || row.sessionId || '';
const holds = (typed, ...values) => !typed || values.some((value) => String(value ?? '').toLowerCase().includes(typed));
const isOwed = (row) => row.kind === 'debt' || row.kind === 'shortage';
// Every row that is not money taken.
const isNotTaken = (row) => isOwed(row) || row.kind === 'shortfall';
const nameOfPerson = (person) => person?.name || person?.fullName || [person?.firstName, person?.lastName].filter(Boolean).join(' ');
const groupsOf = (rows) => {
  const groups = {};
  rows.forEach((r) => { (groups[r.paymentReceipt] = groups[r.paymentReceipt] || []).push(r); });
  return Object.entries(groups).map(([receiptNum, group]) => ({ receiptNum, group }));
};

const COLUMNS = [
  ['paymentModule', 'Module'], ['paymentPoint', 'Paypoint'], ['paymentAmount', 'Amount'],
  ['paymentReceipt', 'Receipt no.'], ['paymentDate', 'Date'], ['paymentHandler', 'Handler'],
  ['paymentFor', 'For'], ['paymentOrder', 'Order no.'], ['sessionNo', 'Session ID'], ['paymentApprover', 'Approved by'],
];

/** Opens the order or session in View Reports, the way the journal's links do. */
const ReportLink = ({ type, id, date, newTab, onOpen, children }) => (
  <Link className='pr-link' state={{ from: 'Payment receipts' }} to={`/pos?${new URLSearchParams({ openGlSource: `${type}:${id}`, openGlDate: date })}`} title={`Open this ${type === 'Orders' ? 'order' : 'session'} in View Reports`} {...(newTab ? { target: '_blank', rel: 'noreferrer' } : { onClick: onOpen })}>{children}</Link>
);

// Back from an order or session opened here finds this window open again,
// with the filters, view and order it had. The mark sits on the page's own
// history entry, so a fresh visit from the menu opens nothing.
const MARK = 'receiptsOpen';
const leftOpen = () => window.history.state?.[MARK] || null;
const forget = () => {
  if (!leftOpen()) return;
  const rest = { ...window.history.state };
  delete rest[MARK];
  window.history.replaceState(rest, '');
};

/** For the page holding the window: calls reopen when the reader comes Back
 *  to it from a link inside the window. A page that stays mounted (View
 *  Reports inside the till) only hears it through popstate. */
export const useReopenReceipts = (reopen) => {
  const latest = useRef(reopen);
  latest.current = reopen;
  useEffect(() => {
    const check = () => { if (leftOpen()) latest.current(); };
    check();
    window.addEventListener('popstate', check);
    return () => window.removeEventListener('popstate', check);
  }, []);
};

const Person = ({ id, people }) => {
  const name = nameOfPerson(people.get(String(id)));
  return <span>{id}{name ? <small>{name}</small> : null}</span>;
};

// fixedRange ({ from, to }) pins the dates, for a view of one period such as
// the Session Manager reconciliation, where the dates are not the viewer's
// to change. title names the view; actions sit above the figures and stay
// in view while they scroll; footer goes under them.
//
// Opened anywhere else, it can also show the reconciliation of the chosen
// dates (Show reconciliation): the same money, debts and shortages the
// Session Manager is shown before it starts, without approving or declining,
// and the decision made, when one day is chosen.
const PaymentReceiptsModal = ({ open, onClose, paymentReceipts: receiptsProp, title = 'Payment receipts', fixedRange = null, footer = null, notice = null, actions = null }) => {
  const { employees, paymentMethods, companyRecord, centralCompany, allowBacklogs, getSessionStart, getSessionEnd, fetchServer, server, company } = useContext(ContextProvider);
  const staffDebt = useStaffDebt();
  const shortageAccounts = useShortageAccounts(open);
  const [reconOn, setReconOn] = useState(false);
  const [recon, setRecon] = useState(null);
  const [reconState, setReconState] = useState({ loading: false, error: '' });
  // Memoised so the empty-list fallback is one array, not a new one each
  // render that would rerun every useMemo below.
  const everyReceipt = useMemo(() => (reconOn ? (recon?.rows || []) : (receiptsProp || [])), [reconOn, recon, receiptsProp]);
  // Filtered here, once, because every figure and download below comes from
  // it. getSessionStart is remade on every render of the app.
  const currentDay = currentDayWindow(getSessionStart).start;
  const paymentReceipts = useMemo(() => receiptsForViewer(everyReceipt, companyRecord, currentDay), [everyReceipt, companyRecord, currentDay]);
  const heldBack = everyReceipt.length - paymentReceipts.length;
  const companyLogoUrl = centralCompany?.logoUrl || companyRecord?.logoUrl || null;
  const earliestDate = useMemo(() => paymentReceipts.reduce((first, row) => {
    const day = dayOfRow(row.paymentDate);
    return day && (!first || day < first) ? day : first;
  }, ''), [paymentReceipts]);

  // Users without backlog access see the current day only
  // (Resources/viewWindow.js).
  const isNonAdmin = !fixedRange && companyRecord?.status !== 'admin' && !allowBacklogs;
  const getViewDays = () => {
    const { start, end } = currentDayWindow(getSessionStart);
    return { today: end, dayStart: start };
  };

  const payPointAccounts = useMemo(() => {
    const points = (paymentMethods || []).reduce((held, method) => {
      const cash = method.name === 'cash';
      held[method.name] = method.i_d ? (cash ? `${method.i_d}` : `${method.i_d}-${method.account}`) : method.name;
      return held;
    }, {});
    return { ...points, Employee: 'EMPLOYEE' };
  }, [paymentMethods]);
  const pointName = (point) => payPointAccounts[point] || point;

  // Every place a person is named looks here. One pass over the staff, not
  // one for each of what can be thousands of rows.
  const people = useMemo(() => {
    const found = new Map();
    (employees || []).forEach((person) => {
      [person.id, person.i_d].forEach((id) => { if (id !== undefined && id !== null && id !== '') found.set(String(id), person); });
    });
    return found;
  }, [employees]);

  const [filter, setFilter] = useState({ from: earliestDate, to: '', paypoint: [], module: [], handler: [], approver: [], receipt: '', order: '', session: '', onlyDuplicates: false });

  const restored = useRef(false);
  // Clamp the date filters to the current day for users without backlog access
  useEffect(() => {
    // The reconciliation is read for the dates chosen; resetting them to
    // what it returned would read again without end.
    if (reconOn) return;
    if (fixedRange) {
      setFilter(f => ({ ...f, from: fixedRange.from, to: fixedRange.to }));
    } else if (isNonAdmin) {
      const { dayStart, today } = getViewDays();
      setFilter(f => ({ ...f, from: dayStart, to: today }));
    } else if (!restored.current) {
      setFilter(f => ({ ...f, from: earliestDate, to: '' }));
    }
    // Lists fixedRange.from and fixedRange.to. The fixedRange object itself is
    // new on every render and setFilter here would then loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyRecord, earliestDate, isNonAdmin, fixedRange?.from, fixedRange?.to, reconOn]);

  // Reads the reconciliation of the chosen business days. A month at most:
  // it brings every order and session of the range.
  const today = () => currentDayWindow(getSessionStart).end;
  const reconFrom = filter.from || today();
  const reconTo = filter.to || today();
  const reconDays = Math.round((new Date(reconTo).getTime() - new Date(reconFrom).getTime()) / 86400000) + 1;
  const [reconTry, setReconTry] = useState(0);
  useEffect(() => {
    if (!reconOn || !open) return undefined;
    if (reconDays > 31) { setRecon(null); setReconState({ loading: false, error: 'Choose 31 days or fewer to see the reconciliation.' }); return undefined; }
    if (reconDays < 1) { setRecon(null); setReconState({ loading: false, error: 'The end date is before the start date.' }); return undefined; }
    let cancelled = false;
    setReconState({ loading: true, error: '' });
    loadReconciliation({ fetchServer, server, company, from: reconFrom, to: reconTo, getSessionStart, getSessionEnd, staffDebt: staffDebt.on, wording: (lines) => linesInWords(lines, shortageAccounts.accounts) })
      .then((result) => { if (!cancelled) { setRecon(result); setReconState({ loading: false, error: '' }); } })
      .catch((error) => { if (!cancelled) setReconState({ loading: false, error: error.message || 'Could not load the reconciliation.', retry: true }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconOn, open, reconFrom, reconTo, reconTry]);

  const [viewType, setViewType] = useState('table');
  const [showSubtotals, setShowSubtotals] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: 'paymentDate', direction: 'desc' });
  const [saving, setSaving] = useState('');
  const [saveError, setSaveError] = useState('');
  const [whyOf, setWhyOf] = useState(null);

  // Picks up what the window showed before a link inside it was followed.
  // The date clamp above still applies to someone without backlog access.
  const leaving = useRef(false);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open) {
      leaving.current = false;
      const saved = leftOpen();
      if (saved && typeof saved === 'object') {
        restored.current = true;
        if (saved.filter) setFilter((f) => (isNonAdmin && !fixedRange ? { ...f, ...saved.filter, from: f.from, to: f.to } : { ...f, ...saved.filter }));
        if (saved.viewType) setViewType(saved.viewType);
        if (typeof saved.showSubtotals === 'boolean') setShowSubtotals(saved.showSubtotals);
        if (saved.sortConfig) setSortConfig(saved.sortConfig);
      }
    } else if (wasOpen.current && !leaving.current) {
      // Closed by the reader, so Back should not bring it up again.
      forget();
      restored.current = false;
    }
    wasOpen.current = open;
    // Runs on opening and closing only; the rest is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const leaveFor = () => {
    leaving.current = true;
    window.history.replaceState({ ...window.history.state, [MARK]: { filter, viewType, showSubtotals, sortConfig } }, '');
    onClose();
  };

  const filteredReceipts = useMemo(() => {
    const allows = (chosen, value) => !chosen.length || chosen.includes(String(value));
    const receipt = filter.receipt.trim();
    const order = filter.order.trim().toLowerCase();
    const session = filter.session.trim().toLowerCase();
    let effectiveFrom = filter.from;
    let effectiveTo = filter.to;
    if (isNonAdmin) {
      const { dayStart, today: lastDay } = getViewDays();
      if (!effectiveFrom || effectiveFrom < dayStart) effectiveFrom = dayStart;
      if (!effectiveTo || effectiveTo > lastDay) effectiveTo = lastDay;
    }
    let data = paymentReceipts.filter(r => {
      const d = dayOfRow(r.paymentDate);
      // A row with no readable date shows only to those with every date open.
      if (!d && isNonAdmin) return false;
      if (d && effectiveFrom && d < effectiveFrom) return false;
      if (d && effectiveTo && d > effectiveTo) return false;
      return allows(filter.paypoint, r.paymentPoint) && allows(filter.module, r.paymentModule) && allows(filter.handler, r.paymentHandler) && allows(filter.approver, r.paymentApprover)
        && holds(order, r.paymentOrder) && holds(session, r.sessionNo, r.sessionId)
        && (!receipt || String(r.paymentReceipt) === receipt);
    });
    if (filter.onlyDuplicates) {
      const receiptCount = {};
      data.forEach(r => { const key = String(r.paymentReceipt); receiptCount[key] = (receiptCount[key] || 0) + 1; });
      data = data.filter(r => receiptCount[String(r.paymentReceipt)] > 1);
    }
    const { key, direction } = sortConfig;
    const valueOf = (row) => (key === 'paymentDate' ? new Date(row[key]).getTime() || 0 : key === 'paymentAmount' ? Number(row[key] || 0) : key === 'sessionNo' ? sessionOf(row) : row[key] ?? '');
    return [...data].sort((a, b) => {
      const [aVal, bVal] = [valueOf(a), valueOf(b)];
      if (aVal < bVal) return direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return direction === 'asc' ? 1 : -1;
      return 0;
    });
    // getViewDays is remade on every render, so listing it would rerun this each
    // render. The listed values are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentReceipts, filter, sortConfig, isNonAdmin]);

  const summary = useMemo(() => {
    const paypoints = unique(filteredReceipts, 'paymentPoint');
    const modules = unique(filteredReceipts, 'paymentModule');
    const matrix = {};
    const rowTotals = {};
    const colTotals = {};
    modules.forEach((m) => { matrix[m] = {}; rowTotals[m] = 0; paypoints.forEach((p) => { matrix[m][p] = 0; }); });
    paypoints.forEach((p) => { colTotals[p] = 0; });
    let grandTotal = 0;
    filteredReceipts.forEach((r) => {
      const amount = Number(r.paymentAmount || 0);
      matrix[r.paymentModule][r.paymentPoint] += amount;
      rowTotals[r.paymentModule] += amount;
      colTotals[r.paymentPoint] += amount;
      grandTotal += amount;
    });
    return { paypoints, modules, matrix, rowTotals, colTotals, grandTotal };
  }, [filteredReceipts]);

  // Held here, above the early return, so the hook runs on every render.
  const filterDraft = useDraft({ from: filter.from, to: filter.to, paypoint: filter.paypoint, module: filter.module, handler: filter.handler, approver: filter.approver, onlyDuplicates: filter.onlyDuplicates });
  if (!open) return null;

  const isGrouped = filter.onlyDuplicates && showSubtotals;
  // Debt and shortage rows (the Session Manager reconciliation) also show
  // how much of each has been recovered and how much remains. They are owed,
  // not received, so they are counted apart from the money.
  const showOwed = paymentReceipts.some(isOwed);
  // A session that ended short has its reason in a column of its own. With no
  // such session in the list, the column would be empty and is left out.
  const showWhy = paymentReceipts.some((r) => r.sessionNote);
  const whyHeading = staffDebt.on ? 'Why debt' : 'Why short';
  const total = sumOf(filteredReceipts, 'paymentAmount');
  const owed = sumOf(filteredReceipts.filter(isNotTaken), 'paymentAmount');
  const reconWaiting = reconOn && reconState.loading;
  const chosenCount = [filter.paypoint, filter.module, filter.handler, filter.approver, filter.receipt, filter.order, filter.session].filter((chosen) => chosen.length).length + (filter.onlyDuplicates ? 1 : 0);

  // ---- Downloads ----
  const companyInfo = { name: companyRecord.name, address: '', phone: '', email: '' };
  const dateRange = { startDate: filter.from, endDate: filter.to };
  // The files print a filter left open as "Any", which an empty list is not.
  const printed = { ...filter, paypoint: filter.paypoint.length ? filter.paypoint : '', module: filter.module.length ? filter.module : '', handler: filter.handler.length ? filter.handler : '', approver: filter.approver.length ? filter.approver : '' };
  const makers = {
    pdf: () => exportReceiptsTableToPDF({ payPointAccounts, dbName: companyRecord.name, filteredReceipts: isGrouped ? groupsOf(filteredReceipts) : filteredReceipts, filter: printed, resultCount: filteredReceipts.length, employees, grouped: isGrouped, logoUrl: companyLogoUrl }),
    excel: () => {
      const columns = [
        { name: 'Module', reference: 'paymentModule' },
        { name: 'Paypoint', reference: 'paymentPoint' },
        { name: 'Amount', reference: 'paymentAmount', numeric: true },
        ...(showOwed ? [{ name: 'Recovered', reference: 'recoveredAmount', numeric: true }, { name: 'Remaining', reference: 'remainingAmount', numeric: true }] : []),
        { name: 'Receipt #', reference: 'paymentReceipt' },
        { name: 'Date', reference: 'paymentDate' },
        { name: 'Handler', reference: 'paymentHandler' },
        { name: 'For', reference: 'paymentFor' },
        { name: 'Order No.', reference: 'paymentOrder' },
        { name: 'Session ID', reference: 'sessionNo' },
        { name: 'Approved By', reference: 'paymentApprover' },
        ...(filteredReceipts.some((r) => r.sessionNote) ? [{ name: 'Why the session ended short', reference: 'sessionNote' }] : []),
      ];
      const named = (id) => { const name = nameOfPerson(people.get(String(id))); return name ? `${id} (${name})` : id; };
      const rows = filteredReceipts.map((r) => ({ ...r, paymentPoint: pointName(r.paymentPoint), paymentHandler: named(r.paymentHandler), paymentApprover: named(r.paymentApprover), paymentOrder: r.paymentOrder ?? '', sessionNo: sessionOf(r), sessionNote: r.sessionNote || '' }));
      return generateExcel(isGrouped ? groupsOf(rows) : rows, columns, companyInfo, dateRange, `${companyRecord.name} Payment Receipts Report`, printed, isGrouped);
    },
    summaryPdf: () => exportSummaryMatrixToPDF({ summary, payPointAccounts, title: 'Payment Receipts Summary by Module and Paypoint', filters: { from: filter.from, to: filter.to }, logoUrl: companyLogoUrl }),
    summaryExcel: () => {
      const columns = [
        { name: 'Module', reference: 'module' },
        ...summary.paypoints.map((p) => ({ name: pointName(p), reference: `pp_${p}`, numeric: true })),
        { name: 'Row Total', reference: 'rowTotal', numeric: true },
      ];
      const rows = summary.modules.map((m) => ({
        module: String(m).toUpperCase(),
        ...Object.fromEntries(summary.paypoints.map((p) => [`pp_${p}`, summary.matrix[m][p]])),
        rowTotal: summary.rowTotals[m],
      }));
      return generateExcel(rows, columns, companyInfo, dateRange, 'Payment Receipts Summary (Module x Paypoint)', printed, false);
    },
  };
  const download = async (key) => {
    setSaving(key);
    setSaveError('');
    try {
      await makers[key]();
    } catch (e) {
      console.warn('Payment receipts: the file could not be made', e);
      setSaveError('The file could not be made. Try again.');
    } finally {
      setSaving('');
    }
  };
  const downloadButton = (key, label) => (
    <Button small disabled={!!saving || reconWaiting || !filteredReceipts.length} onClick={() => download(key)}><IoDownloadOutline /> {saving === key ? 'Preparing...' : label}</Button>
  );

  // ---- Filters ----
  // Dates, the pickers and the repeated-numbers tick wait for Apply filters.
  // The order, session and receipt boxes are searches and stay instant.
  const draft = filterDraft.draft;
  const badDates = !!draft.from && !!draft.to && draft.from > draft.to;
  const applyFilters = () => { if (!badDates) setFilter((f) => ({ ...f, ...draft })); };
  const setDate = (key) => (event) => {
    let value = event.target.value;
    if (isNonAdmin) {
      const { dayStart, today: lastDay } = getViewDays();
      if (value < dayStart) value = dayStart;
      if (value > lastDay) value = lastDay;
    }
    filterDraft.set(key, value);
  };
  const choose = (key) => (value) => setFilter((f) => ({ ...f, [key]: value }));
  const pick = (key) => (value) => filterDraft.set(key, value);
  const clearFilters = () => {
    setFilter((f) => ({ ...f, paypoint: [], module: [], handler: [], approver: [], receipt: '', order: '', session: '', onlyDuplicates: false }));
    setShowSubtotals(false);
  };
  const viewDays = isNonAdmin ? getViewDays() : null;
  const optionsOf = (key, name = String) => unique(paymentReceipts, key).map((value) => [String(value), String(name(value))]);
  const handlerName = (id) => { const name = nameOfPerson(people.get(String(id))); return name ? `${name} (${id})` : id; };

  // ---- Rows ----
  // A window pinned to one period stands over a decision being made, so its
  // links leave it open. Someone who cannot open the till sees plain text.
  const opensReports = companyRecord?.status === 'admin' || ['all', 'pos'].some((permission) => (companyRecord?.permissions || []).includes(permission));
  const linkTo = (type, id, date) => {
    if (id === '' || id === null || id === undefined) return '-';
    return opensReports ? <ReportLink type={type} id={id} date={date} newTab={!!fixedRange} onOpen={leaveFor}>{id}</ReportLink> : id;
  };
  const orderLink = (r) => linkTo('Orders', r.paymentOrder, dayOfRow(r.paymentDate));
  // A folio payment opens its folio. The server checks Folios access again
  // when it opens; this only spares people a link that would be refused.
  const opensFolios = companyRecord?.status === 'admin' || ['all', 'folios'].some((permission) => (companyRecord?.permissions || []).includes(permission));
  const forCell = (r) => (r.paymentFolio && opensFolios
    ? <Link className='pr-link' state={{ from: 'Payment receipts' }} to={`/folios?${new URLSearchParams({ folio: r.paymentFolio })}`} title='Open this folio' {...(fixedRange ? { target: '_blank', rel: 'noreferrer' } : { onClick: leaveFor })}>{r.paymentFor}</Link>
    : r.paymentFor);
  const sessionLink = (r) => <>{linkTo('POSSessions', sessionOf(r), Number(r.sessionId) ? localDate(Number(r.sessionId)) : dayOfRow(r.paymentDate))}</>;
  const whyCell = (r) => {
    if (!r.sessionNote) return '-';
    return r.sessionNoteMissing ? r.sessionNote : <button type='button' className='pr-link pr-show-why' aria-haspopup='dialog' onClick={() => setWhyOf(r)}>{staffDebt.on ? 'Show why debt' : 'Show why short'}</button>;
  };
  const sortBy = (key) => setSortConfig((s) => ({ key, direction: s.key === key && s.direction === 'asc' ? 'desc' : 'asc' }));
  const heading = ([key, label]) => (
    <th key={key} className={key === 'paymentAmount' ? 'is-num' : undefined} aria-sort={sortConfig.key === key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type='button' className='ux-sort' onClick={() => sortBy(key)}>
        {label}{sortConfig.key === key ? (sortConfig.direction === 'asc' ? <IoArrowUp aria-hidden='true' /> : <IoArrowDown aria-hidden='true' />) : null}
      </button>
    </th>
  );
  const owedCells = (row, shown) => (showOwed ? [['recoveredAmount', 'Recovered'], ['remainingAmount', 'Remaining']].map(([key, label]) => (
    <td key={key} data-label={label} className='is-num'>{shown ? money(row[key]) : ''}</td>
  )) : null);
  const receiptRow = (r, key) => (
    <tr key={key}>
      <td><strong>{String(r.paymentModule || '').toUpperCase()}</strong></td>
      <td data-label='Paypoint'>{pointName(r.paymentPoint)}</td>
      <td data-label='Amount' className='is-num'>{money(r.paymentAmount)}</td>
      {owedCells(r, isOwed(r))}
      <td data-label='Receipt no.'>{r.paymentReceipt}</td>
      <td data-label='Date'>{dateText(r.paymentDate)}</td>
      <td data-label='Handler'><Person id={r.paymentHandler} people={people} /></td>
      <td data-label='For'>{forCell(r)}</td>
      <td data-label='Order no.'>{orderLink(r)}</td>
      <td data-label='Session ID'>{sessionLink(r)}</td>
      {showWhy ? <td data-label={whyHeading}>{whyCell(r)}</td> : null}
      <td data-label='Approved by'><Person id={r.paymentApprover} people={people} /></td>
    </tr>
  );
  const totalRow = (key, label, rows) => (
    <tr key={key} className='is-total'>
      <td colSpan={2}>{label}</td>
      <td data-label='Amount' className='is-num'>{money(sumOf(rows, 'paymentAmount'))}</td>
      {owedCells({ recoveredAmount: sumOf(rows, 'recoveredAmount'), remainingAmount: sumOf(rows, 'remainingAmount') }, true)}
      <td colSpan={showWhy ? 8 : 7} className='pr-blank' />
    </tr>
  );
  const listKey = JSON.stringify([filter, sortConfig, viewType, isGrouped, reconOn]);

  // ---- Summary. The longer of the two lists runs down the page, so many
  // paypoints never push the table sideways. ----
  const upper = (m) => String(m).toUpperCase();
  const grid = summary.paypoints.length > summary.modules.length
    ? { first: 'Paypoint', rows: summary.paypoints, rowName: pointName, rowTotal: (p) => summary.colTotals[p], cols: summary.modules, colName: upper, colTotal: (m) => summary.rowTotals[m], cell: (p, m) => summary.matrix[m][p] }
    : { first: 'Module', rows: summary.modules, rowName: upper, rowTotal: (m) => summary.rowTotals[m], cols: summary.paypoints, colName: pointName, colTotal: (p) => summary.colTotals[p], cell: (m, p) => summary.matrix[m][p] };

  const reconTotals = recon ? totalsOf(recon.rows) : null;
  const verdicts = recon && reconFrom === reconTo ? describeVerdicts(recon.managers.filter((m) => m.businessDate === reconFrom)) : [];

  return (
    <SlideOver
      className={`pr-window${fixedRange ? ' is-pinned' : ''}`}
      title={title}
      subtitle={fixedRange ? '' : 'Money received, with the paypoint, handler and approval of each payment.'}
      onClose={onClose}
      footer={(
        <>
          {downloadButton('summaryPdf', 'Summary PDF')}
          {downloadButton('summaryExcel', 'Summary Excel')}
          {downloadButton('pdf', 'Receipts PDF')}
          {downloadButton('excel', 'Receipts Excel')}
          <Button small onClick={onClose}>Close</Button>
        </>
      )}
    >
      {notice}
      {heldBack > 0 ? <Notice tone='warn' title='Open POS sessions are left out'>Payments of POS sessions still open are not in this list, its totals or its downloads. They are added once each session is closed.</Notice> : null}
      {saveError ? <Notice tone='warn' title='Download'>{saveError}</Notice> : null}
      {actions}

      <section className='pr-filters' aria-label='Filters'>
        <Field label='From'><input type='date' value={draft.from} disabled={!!fixedRange} min={viewDays ? viewDays.dayStart : earliestDate} max={viewDays ? viewDays.today : undefined} onChange={setDate('from')} /></Field>
        <Field label='To'><input type='date' value={draft.to} disabled={!!fixedRange} min={viewDays ? viewDays.dayStart : draft.from} max={viewDays ? viewDays.today : undefined} onChange={setDate('to')} /></Field>
        <PickMany label='Paypoint' value={draft.paypoint} onChange={pick('paypoint')} options={optionsOf('paymentPoint', pointName)} />
        <PickMany label='Module' value={draft.module} onChange={pick('module')} options={optionsOf('paymentModule')} />
        <PickMany label='Handler' value={draft.handler} onChange={pick('handler')} options={optionsOf('paymentHandler', handlerName)} />
        <PickMany label='Approved by' value={draft.approver} onChange={pick('approver')} options={optionsOf('paymentApprover', handlerName)} />
        <Field label='Order no.'><input type='search' value={filter.order} placeholder='All or part of it' onChange={(event) => choose('order')(event.target.value)} /></Field>
        <Field label='Session ID'><input type='search' value={filter.session} placeholder='All or part of it' onChange={(event) => choose('session')(event.target.value)} /></Field>
        <Field label='Receipt no.'><input type='text' value={filter.receipt} placeholder='Exact number' onChange={(event) => choose('receipt')(event.target.value)} /></Field>
        <div className='pr-ticks'>
          <Check label='Only repeated receipt numbers' checked={draft.onlyDuplicates} onChange={(event) => pick('onlyDuplicates')(event.target.checked)} />
          {filter.onlyDuplicates ? <Check label='Subtotal for each receipt number' checked={showSubtotals} onChange={(event) => setShowSubtotals(event.target.checked)} /> : null}
          <ApplyFilters changed={filterDraft.changed && !badDates} onApply={applyFilters} clearable={!!chosenCount} onClear={clearFilters} />
          {badDates ? <span className='ux-pending' role='status'>The From date is after the To date. Pick an earlier From date.</span> : null}
        </div>
        {!fixedRange ? (
          <div className='pr-recon-switch'>
            <Switch label='Show reconciliation' hint={staffDebt.shown ? 'Money taken, debts and shortages for these business days, as checked before the Session Manager starts.' : 'Money taken and what was short for these business days, as checked before the Session Manager starts.'} checked={reconOn} onChange={(event) => { setReconOn(event.target.checked); if (!event.target.checked) setRecon(null); }} />
          </div>
        ) : null}
      </section>

      {reconOn && reconState.error ? <Notice tone='warn' title='Reconciliation' action={reconState.retry ? <Button small onClick={() => setReconTry((n) => n + 1)}>Try again</Button> : null}>{reconState.error}</Notice> : null}
      {reconOn && !reconState.error ? (
        <section className='pr-block' aria-label='Reconciliation'>
          <h3 className='ux-section'>{`Reconciliation of ${reconFrom}${reconTo !== reconFrom ? ` to ${reconTo}` : ''}`}</h3>
          <div className='ux-stats pr-stats'>
            {reconFigures(staffDebt, reconTotals).map(([label, key]) => (
              <Stat key={key} label={label} value={money(reconTotals?.[key])} loading={reconWaiting || !reconTotals} />
            ))}
          </div>
          {!reconWaiting && reconTotals && reconFrom === reconTo ? (
            <div className='sm-reconcile-verdicts'>
              {verdicts.length
                ? verdicts.map((v, i) => <p key={i} className={`sm-verdict sm-verdict-${v.status}`}>{v.text}</p>)
                : <p className='sm-verdict sm-verdict-none'>No Session Manager was stopped on this business day, so there is no decision for it.</p>}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className='ux-block-head pr-found'>
        <p role='status'>
          {reconWaiting ? 'Loading the reconciliation...' : (
            <>
              <strong>{money(total)}</strong> from {count(filteredReceipts.length)} {filteredReceipts.length === 1 ? 'entry' : 'entries'}
              {owed ? `, of which ${money(owed)} is ${staffDebt.shown ? 'debts and shortages' : 'short or unpaid'} and ${money(total - owed)} was received` : ''}
            </>
          )}
        </p>
        <div className='dash-switch' role='group' aria-label='Show receipts as'>
          {[['table', 'Table'], ['card', 'Cards']].map(([key, text]) => <button key={key} type='button' aria-pressed={viewType === key} onClick={() => setViewType(key)}>{text}</button>)}
        </div>
      </div>

      {reconWaiting ? <div className='pr-frame'><Loading label='Loading the reconciliation' rows={6} /></div> : !filteredReceipts.length ? (
        <div className='pr-frame'><Empty title='No receipts found'>{chosenCount ? 'Nothing matches these filters.' : 'No payment was received on these dates.'}</Empty></div>
      ) : (
        <>
          <section className='pr-block' aria-label='Summary by module and paypoint'>
            <h3 className='ux-section'>Summary by module and paypoint</h3>
            <div className='pr-frame'>
              <Paged rows={grid.rows} label={`${grid.first.toLowerCase()}s`} size={10} resetKey={listKey}>{(shown) => (
                <table className='ux-table pr-summary'>
                  <thead><tr><th>{grid.first}</th>{grid.cols.map((col) => <th key={col} className='is-num'>{grid.colName(col)}</th>)}<th className='is-num'>Total</th></tr></thead>
                  <tbody>
                    {shown.map((row) => (
                      <tr key={row}>
                        <td><strong>{grid.rowName(row)}</strong></td>
                        {grid.cols.map((col) => <td key={col} data-label={grid.colName(col)} className='is-num'>{money(grid.cell(row, col))}</td>)}
                        <td data-label='Total' className='is-num'><strong>{money(grid.rowTotal(row))}</strong></td>
                      </tr>
                    ))}
                    <tr className='is-total'>
                      <td>Total</td>
                      {grid.cols.map((col) => <td key={col} data-label={grid.colName(col)} className='is-num'>{money(grid.colTotal(col))}</td>)}
                      <td data-label='Total' className='is-num'>{money(summary.grandTotal)}</td>
                    </tr>
                  </tbody>
                </table>
              )}</Paged>
            </div>
          </section>

          <section className='pr-block' aria-label='Receipts'>
            <h3 className='ux-section'>Receipts</h3>
            {viewType === 'card' ? (
              <div className='pr-frame'>
                <Paged rows={filteredReceipts} label='receipts' size={20} resetKey={listKey}>{(shown, start) => (
                  <ul className='pr-cards'>
                    {shown.map((r, index) => (
                      <li key={start + index}>
                        <h4>{String(r.paymentModule || '').toUpperCase()}<span>{money(r.paymentAmount)}</span></h4>
                        <dl>
                          {[
                            ['Paypoint', pointName(r.paymentPoint)],
                            ...(isOwed(r) ? [['Recovered', money(r.recoveredAmount)], ['Remaining', money(r.remainingAmount)]] : []),
                            ['Receipt no.', r.paymentReceipt], ['Date', dateText(r.paymentDate)],
                            ['Handler', <Person key='handler' id={r.paymentHandler} people={people} />],
                            ['For', forCell(r)], ['Order no.', orderLink(r)], ['Session ID', sessionLink(r)],
                            ...(r.sessionNote ? [[whyHeading, whyCell(r)]] : []),
                            ['Approved by', <Person key='approver' id={r.paymentApprover} people={people} />],
                          ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
                        </dl>
                      </li>
                    ))}
                  </ul>
                )}</Paged>
              </div>
            ) : (
              <div className='pr-frame'>
                <Paged rows={isGrouped ? groupsOf(filteredReceipts) : filteredReceipts} label={isGrouped ? 'receipt numbers' : 'receipts'} size={20} resetKey={listKey}>{(shown, start) => (
                  <table className='ux-table pr-table'>
                    <thead>
                      <tr>
                        {COLUMNS.slice(0, 3).map(heading)}
                        {showOwed ? <><th className='is-num'>Recovered</th><th className='is-num'>Remaining</th></> : null}
                        {COLUMNS.slice(3, -1).map(heading)}
                        {showWhy ? heading(['sessionNote', whyHeading]) : null}
                        {COLUMNS.slice(-1).map(heading)}
                      </tr>
                    </thead>
                    <tbody>
                      {isGrouped
                        ? shown.map(({ receiptNum, group }) => [...group.map((r, index) => receiptRow(r, `${receiptNum}-${index}`)), totalRow(`${receiptNum}-total`, `Subtotal for receipt ${receiptNum}`, group)])
                        : shown.map((r, index) => receiptRow(r, start + index))}
                      {totalRow('total', `Total, all ${count(filteredReceipts.length)}`, filteredReceipts)}
                    </tbody>
                  </table>
                )}</Paged>
              </div>
            )}
          </section>
        </>
      )}
      {footer}
      {whyOf ? (
        <Dialog title={staffDebt.on ? 'Why there is a debt' : 'Why the session ended short'} onClose={() => setWhyOf(null)} footer={<Button onClick={() => setWhyOf(null)}>Close</Button>}>
          <p className='pr-why'>{whyOf.sessionNote}</p>
          <p className='ux-note'>{[`Session ${sessionOf(whyOf)}`, whyOf.sessionNoteBy ? `written by ${handlerName(whyOf.sessionNoteBy)}` : '', whyOf.sessionNoteAt ? new Date(whyOf.sessionNoteAt).toLocaleString() : ''].filter(Boolean).join(', ')}</p>
        </Dialog>
      ) : null}
    </SlideOver>
  );
};

export default PaymentReceiptsModal;
