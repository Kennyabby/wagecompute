import { Fragment, useContext, useEffect, useMemo, useState } from 'react';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Dialog, Empty, Field, LoadFailed, Loading, Notice, Stat, Tabs, TableRoom, Tag } from '../Shared/ui/kit';
import './OfflineSync.css';
import { loadPendingChanges, loadAllOrders, loadAllSessionsLocal, loadAllTables, loadAllAppCache, loadAllInventoryTransactions } from '../../Resources/offlineDb';
import { syncPendingChanges } from '../../Resources/offlineSync';

// The same test as the server's isAdminRecord (wageserver accessGuard.js).
export const isFullAdmin = (record) => record?.status === 'admin' || record?.access === 'admin' || (record?.permissions || []).includes('all');

/**
 * Who has Offline Sync: anyone who can use POS or delivery, the two places
 * that save on the device while the connection is down, and admins with
 * every permission. The menu entry and the panel both ask this.
 */
export const mayUseOfflineSync = (record, enabledModules = []) => {
  if (isFullAdmin(record)) return true;
  const held = record?.permissions || [];
  return ['pos', 'delivery'].some((key) => (enabledModules || []).includes(key) && held.includes(key));
};

const WHAT = { order: 'Order', session: 'Session', table: 'Table', inventory: 'Stock movement', inventoryTransaction: 'Stock movement' };
const DOING = { create: 'New', update: 'Change', delete: 'Remove', upsert: 'Save', end: 'End', start: 'Start' };
const when = (value) => (value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const ageOf = (ms) => {
  if (!ms) return 'None';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
};
const summaryOf = (change) => {
  const p = change.payload || {};
  if (change.entityType === 'order') return `Order ${p.orderNumber || ''}${p.status ? `, ${p.status}` : ''}`;
  if (change.entityType === 'session') return `Session started ${when(p.start)}`;
  if (change.entityType === 'table') return /^(table|shop|till)/i.test(p.name || '') ? p.name : `Table ${p.name || p.i_d || ''}`;
  return change.clientId || '';
};

/** The saved record behind a row, opened on request. Raw data for support. */
const Raw = ({ data }) => <pre className='offline-json'>{JSON.stringify(data, null, 2)}</pre>;

/** A table whose rows each open to show their saved data. */
const DataTable = ({ columns, rows, rowKey, label }) => {
  const [open, setOpen] = useState(null);
  return (
    <TableRoom>
      <table className='ux-table offline-table'>
        <thead><tr>{columns.map((column) => <th key={column.label}>{column.label}</th>)}<th className='is-end' aria-label='Details' /></tr></thead>
        <tbody>
          {rows.map((row, index) => {
            const key = String(rowKey(row) ?? index);
            const shown = open === key;
            return (
              <Fragment key={key}>
                <tr>
                  {columns.map((column) => <td key={column.label} data-label={column.label}>{column.value(row)}</td>)}
                  <td className='is-end'>
                    <Button small variant='quiet' aria-expanded={shown} aria-label={`${shown ? 'Hide' : 'Show'} the saved data for ${label} ${key}`} onClick={() => setOpen(shown ? null : key)}>
                      {shown ? 'Hide data' : 'Show data'}
                    </Button>
                  </td>
                </tr>
                {shown ? <tr className='offline-raw-row'><td colSpan={columns.length + 1}><Raw data={row.payload ?? row.data ?? row} /></td></tr> : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </TableRoom>
  );
};

const OfflineSyncModal = ({ isOpen, onClose }) => {
  const { company, companyRecord, fetchServer, server, setAlert, setAlertState, setAlertTimeout, enabledModules, isBrowserOnline } = useContext(ContextProvider);
  const allowed = mayUseOfflineSync(companyRecord, enabledModules);
  // What is saved on the device and the app cache are for support, so only
  // full admins see them.
  const admin = isFullAdmin(companyRecord);
  const online = isBrowserOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine);

  const [view, setView] = useState('queue');
  const [store, setStore] = useState('orders');
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [pending, setPending] = useState([]);
  const [stores, setStores] = useState({ orders: [], sessions: [], tables: [], inventory: [] });
  const [cache, setCache] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [problem, setProblem] = useState('');
  // checking | none (no password set) | ask | open | failed. Admins go straight
  // to open. The unlock lasts until the panel closes, so a cashier cannot
  // reopen it later without an admin typing the password again.
  const [lock, setLock] = useState('checking');
  const [password, setPassword] = useState('');
  const [lockError, setLockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const checkLock = async () => {
    if (admin) { setLock('open'); return; }
    setLock('checking');
    setLockError('');
    const resp = await fetchServer('POST', {}, 'offlineSync/lockStatus', server).catch(() => null);
    if (!resp || resp.err) { setLock('failed'); return; }
    setLock(resp.admin ? 'open' : resp.set ? 'ask' : 'none');
  };
  useEffect(() => {
    if (isOpen && allowed) checkLock();
    // checkLock is remade each render; opening the panel is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, allowed, admin]);

  const unlock = async () => {
    if (unlocking || !password) return;
    setUnlocking(true);
    setLockError('');
    const resp = await fetchServer('POST', { password }, 'offlineSync/unlock', server).catch(() => null);
    setUnlocking(false);
    setPassword('');
    if (resp && !resp.err && resp.ok) { setLock('open'); return; }
    setLockError(resp?.mess || 'The password could not be checked. Check the connection and try again.');
    if (resp?.code === 'NO_PASSWORD') setLock('none');
  };

  const who = company && companyRecord?.emailid ? [company, companyRecord.emailid] : null;
  const load = async () => {
    if (!who) return;
    setState('loading');
    try {
      if (view === 'queue') {
        setPending((await loadPendingChanges(...who)) || []);
      } else if (view === 'stores') {
        const [orders, sessions, tables, inventory] = await Promise.all([
          loadAllOrders(...who).catch(() => []), loadAllSessionsLocal(...who).catch(() => []),
          loadAllTables(...who).catch(() => []), loadAllInventoryTransactions(...who).catch(() => []),
        ]);
        setStores({ orders: orders || [], sessions: sessions || [], tables: tables || [], inventory: inventory || [] });
      } else {
        setCache((await loadAllAppCache(...who).catch(() => [])) || []);
      }
      setState('ready');
    } catch (e) {
      setState('failed');
    }
  };
  useEffect(() => {
    if (isOpen && allowed && lock === 'open') load();
    // load is remade each render; these are what should reload it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, allowed, lock, view, company, companyRecord?.emailid]);
  useEffect(() => { if (!isOpen) { setView('queue'); setProblem(''); setLock('checking'); setPassword(''); setLockError(''); } }, [isOpen]);

  const refused = pending.filter((change) => change.lastStatus === 'rejected');
  const oldest = pending.reduce((most, change) => Math.max(most, change.createdAt ? Date.now() - change.createdAt : 0), 0);
  const longAway = pending.length > 200 || oldest > 7 * 86400000;
  const sorted = useMemo(() => [...pending].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)), [pending]);

  const sendNow = async () => {
    if (!who || syncing) return;
    setSyncing(true);
    setProblem('');
    try {
      await syncPendingChanges(...who, fetchServer, server);
      const left = (await loadPendingChanges(...who)) || [];
      setPending(left);
      setAlertState?.(left.length ? 'warning' : 'success');
      setAlert?.(left.length ? `${left.length} change${left.length === 1 ? '' : 's'} could not be sent. The reasons are listed in Offline Sync.` : 'Every change on this device has been sent.');
      setAlertTimeout?.(4000);
    } catch (e) {
      setProblem('The changes could not be sent. Check the connection and try again.');
    } finally {
      setSyncing(false);
    }
  };

  if (!isOpen) return null;

  if (!allowed) {
    return (
      <Dialog title='Offline sync' onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
        <p>Offline sync is for people who use POS or delivery, and for admins with every permission.</p>
      </Dialog>
    );
  }

  if (lock !== 'open') {
    const asking = lock === 'ask';
    return (
      <Dialog
        title='Offline sync'
        className='offline-dialog'
        onClose={onClose}
        onSubmit={asking ? unlock : undefined}
        footer={(
          <>
            <Button onClick={onClose}>Close</Button>
            {asking ? <Button type='submit' variant='primary' disabled={unlocking || !password}>{unlocking ? 'Checking...' : 'Open Offline Sync'}</Button> : null}
            {lock === 'failed' ? <Button variant='primary' onClick={checkLock}>Try again</Button> : null}
          </>
        )}
      >
        {lock === 'checking' ? <Loading label='Checking access' rows={2} /> : null}
        {lock === 'failed' ? <LoadFailed>Access could not be checked. Opening Offline Sync needs the connection, so try again once it is back.</LoadFailed> : null}
        {lock === 'none' ? (
          <Notice tone='warn' title='Offline Sync is locked'>
            {lockError ? <span role='alert'>{lockError} </span> : null}
            Only admins can open it until an admin sets an Offline Sync password in Settings, General Config. Changes on this device are still sent by themselves when the connection is back.
          </Notice>
        ) : null}
        {asking ? (
          <>
            <p className='ux-note offline-lead'>Ask an admin to type the Offline Sync password. Changes on this device are sent by themselves when the connection is back, so this is only needed to look at them or send them straight away.</p>
            {lockError ? <div className='offline-gap'><Notice tone='warn' title='Not opened'><span role='alert'>{lockError}</span></Notice></div> : null}
            <Field label='Offline Sync password'>
              <input type='password' autoComplete='off' maxLength={100} autoFocus value={password} disabled={unlocking} onChange={(event) => setPassword(event.target.value)} />
            </Field>
          </>
        ) : null}
      </Dialog>
    );
  }

  const views = [
    { key: 'queue', label: `Waiting to send${pending.length ? ` (${pending.length})` : ''}` },
    ...(admin ? [{ key: 'stores', label: 'Saved on this device' }, { key: 'cache', label: 'App cache' }] : []),
  ];
  const storeViews = [
    { key: 'orders', label: `Orders (${stores.orders.length})` },
    { key: 'sessions', label: `Sessions (${stores.sessions.length})` },
    { key: 'tables', label: `Tables (${stores.tables.length})` },
    { key: 'inventory', label: `Stock movements (${stores.inventory.length})` },
  ];
  const STORE_TABLES = {
    orders: { label: 'order', rows: [...stores.orders].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)), key: (row) => row.orderNumber, empty: 'No orders saved on this device.',
      columns: [{ label: 'Order', value: (row) => row.orderNumber }, { label: 'Status', value: (row) => row.status || '-' }, { label: 'Location', value: (row) => row.wrh || '-' }, { label: 'Made', value: (row) => when(row.createdAt) }] },
    sessions: { label: 'session', rows: [...stores.sessions].sort((a, b) => (b.start || 0) - (a.start || 0)), key: (row) => row.start, empty: 'No sessions saved on this device.',
      columns: [{ label: 'Started', value: (row) => when(row.start) }, { label: 'Type', value: (row) => row.type || '-' }, { label: 'Location', value: (row) => row.wrh || '-' }, { label: 'State', value: (row) => (row.active ? <Tag tone='good'>Open</Tag> : <Tag>Ended</Tag>) }] },
    tables: { label: 'table', rows: [...stores.tables].sort((a, b) => (b.i_d || 0) - (a.i_d || 0)), key: (row) => row.i_d, empty: 'No tables saved on this device.',
      columns: [{ label: 'Table', value: (row) => row.name || row.i_d }, { label: 'Location', value: (row) => row.wrh || '-' }, { label: 'Status', value: (row) => row.status || '-' }] },
    inventory: { label: 'stock movement', rows: [...stores.inventory].sort((a, b) => new Date(b.postingDate || b.postingStamp || 0) - new Date(a.postingDate || a.postingStamp || 0)), key: (row) => row.id, empty: 'No stock movements saved on this device.',
      columns: [{ label: 'Date', value: (row) => row.postingDate || when(row.postingStamp) }, { label: 'Entry', value: (row) => row.entryType || '-' }, { label: 'Document', value: (row) => row.documentType || '-' }, { label: 'Product', value: (row) => row.productId || '-' }, { label: 'Location', value: (row) => row.location || '-' }, { label: 'Quantity', value: (row) => row.baseQuantity ?? '-' }] },
  };
  const table = STORE_TABLES[store];

  return (
    <Dialog
      wide
      className='offline-dialog'
      title='Offline sync'
      onClose={onClose}
      footer={(
        <>
          <Button onClick={onClose}>Close</Button>
          {view === 'queue' && pending.length ? (
            <Button variant='primary' disabled={syncing || !online} onClick={sendNow}>{syncing ? 'Sending...' : online ? `Send ${pending.length} now` : 'Waiting for the connection'}</Button>
          ) : null}
        </>
      )}
    >
      <p className='ux-note offline-lead'>Sales, sessions and table changes made while the connection was down are kept on this device and sent by themselves once it is back. Send them now to save them straight away.</p>
      {views.length > 1 ? <Tabs label='Offline sync' items={views} value={view} onChange={setView} /> : null}

      {problem ? <div className='offline-gap'><Notice tone='warn' title='Nothing was sent'><span role='alert'>{problem}</span></Notice></div> : null}

      {state === 'loading' ? <Loading label='Reading this device' rows={4} />
        : state === 'failed' ? <LoadFailed onRetry={load}>What is saved on this device could not be read. Reload the page and try again.</LoadFailed>
          : view === 'queue' ? (
            <>
              <div className='offline-stats'>
                <Stat label='Waiting to send' value={pending.length} />
                <Stat label='Refused by the server' value={refused.length} tone={refused.length ? 'bad' : ''} />
                <Stat label='Oldest change' value={ageOf(oldest)} />
                <Stat label='Connection' value={online ? 'Online' : 'Offline'} tone={online ? 'good' : 'warn'} />
              </div>
              {refused.length ? (
                <div className='offline-gap'>
                  <Notice tone='warn' title={`${refused.length} change${refused.length === 1 ? ' was' : 's were'} refused`}>
                    The server would not save {refused.length === 1 ? 'it' : 'them'}. The reason is on each row. Sending again will not help until the reason is dealt with, for example a closed session or a missing product.
                  </Notice>
                </div>
              ) : null}
              {longAway ? (
                <div className='offline-gap'>
                  <Notice tone='warn' title='This device has been offline for a long time'>
                    {pending.length > 200 ? `${pending.length} changes are waiting` : `The oldest change is ${ageOf(oldest)} old`}. Changes made elsewhere in the meantime are more likely to clash with them, so send them as soon as the connection allows.
                  </Notice>
                </div>
              ) : null}
              {!pending.length ? <Empty title='Nothing waiting'>Every change made on this device has reached the server.</Empty> : (
                <DataTable
                  label='change'
                  rowKey={(row) => row.id}
                  rows={sorted}
                  columns={[
                    { label: 'Made', value: (row) => when(row.createdAt) },
                    { label: 'What', value: (row) => WHAT[row.entityType] || row.entityType || 'Change' },
                    { label: 'Action', value: (row) => DOING[row.op] || row.op || '-' },
                    { label: 'Details', value: summaryOf },
                    { label: 'State', value: (row) => (row.lastStatus === 'rejected'
                      ? <span className='offline-state'><Tag tone='bad'>Refused</Tag><small>{row.lastError || 'No reason given'}</small></span>
                      : row.lastError ? <span className='offline-state'><Tag tone='warn'>Will try again</Tag><small>{row.lastError}</small></span>
                        : <Tag>Waiting</Tag>) },
                  ]}
                />
              )}
            </>
          ) : view === 'stores' ? (
            <>
              <p className='ux-note offline-gap'>A copy of what POS keeps on this device for the signed-in user, so it can keep working without the connection.</p>
              <Tabs label='Saved on this device' items={storeViews} value={store} onChange={setStore} />
              {!table.rows.length ? <Empty>{table.empty}</Empty> : <DataTable label={table.label} rowKey={table.key} rows={table.rows} columns={table.columns} />}
            </>
          ) : (
            <>
              <p className='ux-note offline-gap'>Lists the app keeps on this device to open quickly. They are refreshed from the server when it answers.</p>
              {!cache.length ? <Empty>Nothing is cached for this company.</Empty> : (
                <DataTable
                  label='cache entry'
                  rowKey={(row) => row.key}
                  rows={cache}
                  columns={[
                    { label: 'List', value: (row) => row.key },
                    { label: 'Entries', value: (row) => (Array.isArray(row.data) ? row.data.length : '-') },
                    { label: 'Updated', value: (row) => when(row.updatedAt) },
                  ]}
                />
              )}
            </>
          )}
    </Dialog>
  );
};

export default OfflineSyncModal;
