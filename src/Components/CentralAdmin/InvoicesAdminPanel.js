import { useEffect, useState } from 'react'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import { twoDp } from '../../Resources/twoDp'

// Bank transfer invoices in the Central Admin: the details every invoice
// carries (business, bank account, VAT), and each tenant's invoices with the
// action that matters, marking one paid once the transfer is seen in the
// bank. That starts the tenant's subscription at once and sends them the
// automated payment confirmation (wageserver UserModule/Billing/invoices.js).

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '--')
const today = () => new Date().toISOString().slice(0, 10)

// Company details, in groups. Shown on invoices, the website footer, the
// contact and help pages and email footers (wageserver
// SystemModule/platformCompany.js); the bank account only on invoices.
const GROUPS = [
  { title: 'Registration', fields: [['businessName', 'Legal company name', 'Enterprise Compute Limited'], ['platformName', 'Platform name', 'Enterprise Compute Central'], ['rcNumber', 'RC number', 'For example 1234567'], ['taxId', 'TIN']] },
  { title: 'Contacts', fields: [['supportEmail', 'Support email'], ['supportPhone', 'Support phone'], ['whatsapp', 'WhatsApp number', '+234 800 000 0000'], ['email', 'Accounts email (on invoices)']] },
  { title: 'Social pages (full https:// links)', fields: [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['youtube', 'YouTube'], ['tiktok', 'TikTok']] },
  { title: 'Bank account for invoices', fields: [['bankName', 'Bank'], ['accountName', 'Account name'], ['accountNumber', 'Account number']] },
]

// `section` picks what to show: 'invoices' (Subscriptions tab), 'company'
// (Settings > Company & Bank Details) or both. The invoices list still reads
// the company details, to warn when the bank account is missing.
const InvoicesAdminPanel = ({ requestAdmin, setNotice, tenants = [], database = '', onDatabaseChange, onPaid, section = 'all', onOpenCompany = null }) => {
  const showInvoices = section !== 'company'
  const showCompany = section !== 'invoices'
  const [settings, setSettings] = useState(null)
  const [settingsError, setSettingsError] = useState('')
  const [savingSettings, setSavingSettings] = useState(false)
  const [status, setStatus] = useState('unpaid')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [paying, setPaying] = useState(null)
  const [busy, setBusy] = useState('')
  const [view, setView] = useState(null)

  const loadSettings = async () => {
    const resp = await requestAdmin('GET', 'admin/platform/company-details')
    if (resp.ok) {
      setSettings(resp.details)
      setSettingsError('')
      return
    }
    // A 404 means the server running is older than this screen: the form
    // cannot load until the server with company details is deployed.
    setSettingsError(resp.status === 404
      ? 'The server has not been updated with company details yet. Deploy the latest wageserver, then reload this page.'
      : (resp.mess || 'Could not load the company details.'))
  }
  const loadRows = async () => {
    if (!showInvoices) return
    setLoading(true)
    const resp = await requestAdmin('POST', 'billing/adminListInvoices', { status: status || undefined, database: database || undefined })
    setLoading(false)
    if (resp.ok) setRows(resp.invoices || [])
    else setNotice('error', resp.mess || 'Could not load invoices.')
  }
  useEffect(() => { loadSettings() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadRows() }, [status, database]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveSettings = async (event) => {
    event.preventDefault()
    setSavingSettings(true)
    const resp = await requestAdmin('POST', 'admin/platform/company-details', settings)
    setSavingSettings(false)
    if (resp.ok) {
      setSettings(resp.details)
      setNotice('success', 'Company details saved. The website, new invoices and emails show them from now on.')
    } else {
      setNotice('error', resp.mess || 'Could not save the company details.')
    }
  }

  const open = async (invoiceNumber) => {
    const resp = await requestAdmin('POST', 'billing/adminViewInvoice', { invoiceNumber })
    if (resp.ok) setView({ invoice: resp.invoice, html: resp.html })
    else setNotice('error', resp.mess || 'Could not open the invoice.')
  }

  const markPaid = async (event) => {
    event.preventDefault()
    if (!paying) return
    setBusy(paying.invoiceNumber)
    const resp = await requestAdmin('POST', 'billing/adminMarkInvoicePaid', {
      invoiceNumber: paying.invoiceNumber,
      // Noon on the day chosen, so the date never shifts with the time zone.
      paidAt: paying.paidOn ? `${paying.paidOn}T12:00:00` : undefined,
      note: paying.note,
    })
    setBusy('')
    if (resp.ok) {
      setNotice('success', `${paying.invoiceNumber} marked paid. ${paying.companyName}'s subscription has started and they have been emailed.`)
      setPaying(null)
      loadRows()
      if (onPaid) onPaid()
    } else {
      setNotice('error', resp.mess || 'Could not mark the invoice paid.')
    }
  }

  const cancel = async (row) => {
    const note = window.prompt(`Cancel ${row.invoiceNumber} for ${row.customer?.name || row.database}? Add a reason (optional).`, '')
    if (note === null) return
    setBusy(row.invoiceNumber)
    const resp = await requestAdmin('POST', 'billing/adminCancelInvoice', { invoiceNumber: row.invoiceNumber, note })
    setBusy('')
    if (resp.ok) {
      setNotice('success', `${row.invoiceNumber} cancelled.`)
      loadRows()
    } else {
      setNotice('error', resp.mess || 'Could not cancel the invoice.')
    }
  }

  const bankMissing = settings && !(settings.bankName && settings.accountName && settings.accountNumber)

  return (
    <>
      {showInvoices && (
      <section className='ca-panel' style={{ marginTop: 24 }}>
        <div className='ca-panel-head'>
          <h3>Bank transfer invoices</h3>
          <div className='ca-panel-head-actions'>
            {onOpenCompany && <button className='ca-inline-btn' onClick={onOpenCompany}>Company &amp; bank details</button>}
            <button className='ca-inline-btn' onClick={loadRows} disabled={loading}>{loading ? 'Loading...' : 'Refresh'}</button>
          </div>
        </div>
        <div className='ca-panel-content'>
          <p className='ca-panel-description'>
            When a tenant&apos;s transfer shows in the bank, find the invoice and mark it paid. Their subscription starts immediately for the months on the invoice, and they get the automated payment confirmation email.
            {' '}The bank account printed on invoices is set in Settings &gt; Company &amp; Bank Details.
            {bankMissing ? ' No bank account is saved yet, so tenants cannot get an invoice.' : ''}
          </p>
          <div className='ca-form-grid' style={{ marginBottom: 12 }}>
            <label>
              <span>Tenant</span>
              <select value={database} onChange={(e) => onDatabaseChange(e.target.value)}>
                <option value=''>All tenants</option>
                {tenants.map((t) => <option key={t.database} value={t.database}>{t.companyName} ({t.database})</option>)}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value='unpaid'>Waiting for payment</option>
                <option value='paid'>Paid</option>
                <option value='cancelled'>Cancelled</option>
                <option value=''>All</option>
              </select>
            </label>
          </div>
          <div className='ca-table-wrap'>
            <table className='ca-table'>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Tenant</th>
                  <th>Issued</th>
                  <th>Period</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? rows.map((row) => (
                  <tr key={row.invoiceNumber}>
                    <td><strong>{row.invoiceNumber}</strong><div>{`Valid until ${when(row.dueAt)}`}</div></td>
                    <td>{row.customer?.name || row.database}<div>{row.database}</div></td>
                    <td>{when(row.issuedAt)}</td>
                    <td>{`${row.months} month${row.months === 1 ? '' : 's'}`}</td>
                    <td>{naira(row.totalNaira)}<div>{`incl. VAT ${naira(row.vatNaira)}`}</div></td>
                    <td>
                      {row.status === 'paid' ? `Paid ${when(row.paidAt)}` : row.status === 'cancelled' ? 'Cancelled' : (Number(row.dueAt) < Date.now() ? 'Expired, not paid' : 'Waiting for payment')}
                      {row.paidNote ? <div>{row.paidNote}</div> : null}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className='ca-inline-btn' onClick={() => open(row.invoiceNumber)}>View</button>
                      {row.status === 'unpaid' && (
                        <>
                          <button className='ca-inline-btn' style={{ marginLeft: 6 }} disabled={busy === row.invoiceNumber}
                            onClick={() => setPaying({ invoiceNumber: row.invoiceNumber, companyName: row.customer?.name || row.database, totalNaira: row.totalNaira, months: row.months, paidOn: today(), note: '' })}>
                            Mark paid
                          </button>
                          <button className='ca-inline-btn' style={{ marginLeft: 6 }} disabled={busy === row.invoiceNumber} onClick={() => cancel(row)}>Cancel</button>
                        </>
                      )}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan='7'>{loading ? 'Loading...' : 'No invoices here.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {paying && (
            <form className='ca-form-grid' onSubmit={markPaid} style={{ marginTop: 16 }}>
              <div className='full'>
                <strong>{`Mark ${paying.invoiceNumber} paid: ${naira(paying.totalNaira)} from ${paying.companyName}`}</strong>
                <p className='ca-panel-description'>{`Only once the transfer is in the account. This starts ${paying.months} month${paying.months === 1 ? '' : 's'} of subscription straight away.`}</p>
              </div>
              <label>
                <span>Date the money arrived</span>
                <input type='date' value={paying.paidOn} max={today()} onChange={(e) => setPaying({ ...paying, paidOn: e.target.value })} required />
              </label>
              <label>
                <span>Note (bank reference, who checked it)</span>
                <input type='text' value={paying.note} maxLength={500} onChange={(e) => setPaying({ ...paying, note: e.target.value })} />
              </label>
              <div className='full'>
                <button className='ca-primary-btn' type='submit' disabled={busy === paying.invoiceNumber}>{busy === paying.invoiceNumber ? 'Starting subscription...' : 'Confirm payment and start subscription'}</button>
                <button className='ca-secondary-btn' type='button' onClick={() => setPaying(null)}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      </section>
      )}

      {showCompany && (
      <section className='ca-panel' style={{ marginTop: section === 'company' ? 0 : 24 }}>
        <div className='ca-panel-head'><h3>Company and bank details</h3></div>
        <div className='ca-panel-content'>
          <p className='ca-panel-description'>
            Shown on the website footer, the contact and help pages, email footers and every new invoice, as soon as they are saved. Invoices already sent keep the details they were sent with.
            {bankMissing ? ' Tenants cannot get a bank transfer invoice until the bank, account name and account number are filled in.' : ''}
          </p>
          {settingsError && <p className='ca-panel-description' role='alert'><strong>{settingsError}</strong></p>}
          {settings && (
            <form className='ca-form-grid' onSubmit={saveSettings}>
              {GROUPS.map((group) => (
                <div className='full' key={group.title} style={{ display: 'contents' }}>
                  <div className='full'><strong>{group.title}</strong></div>
                  {group.fields.map(([key, label, placeholder]) => (
                    <label key={key}>
                      <span>{label}</span>
                      <input type='text' value={settings[key] || ''} placeholder={placeholder || ''} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} />
                    </label>
                  ))}
                </div>
              ))}
              <div className='full'><strong>Address and invoice terms</strong></div>
              <label className='full'>
                <span>Business address</span>
                <input type='text' value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} />
              </label>
              <label>
                <span>VAT rate (%)</span>
                <input type='number' min='0' max='50' step='0.01' value={twoDp(settings.vatRatePercent)} onChange={(e) => setSettings({ ...settings, vatRatePercent: e.target.value })} />
              </label>
              <label>
                <span>Days an invoice stays valid</span>
                <input type='number' min='0' max='90' value={twoDp(settings.dueDays)} onChange={(e) => setSettings({ ...settings, dueDays: e.target.value })} />
              </label>
              <label className='full'>
                <span>Note at the foot of each invoice (optional)</span>
                <input type='text' value={settings.note || ''} onChange={(e) => setSettings({ ...settings, note: e.target.value })} />
              </label>
              <div className='full'>
                <button className='ca-primary-btn' type='submit' disabled={savingSettings}>{savingSettings ? 'Saving...' : 'Save company details'}</button>
              </div>
            </form>
          )}
        </div>
      </section>
      )}

      {view &&<InvoiceViewer invoice={view.invoice} html={view.html} onClose={() => setView(null)} />}
    </>
  )
}

export default InvoicesAdminPanel
