import { useEffect, useState } from 'react'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import { twoDp } from '../../Resources/twoDp'
import { Button, Card, Empty, Field, Loading, Notice, Paged, SlideOver, Tag } from '../Shared/ui/kit'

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
  // The invoice open in the side panel, by number, so the panel follows the
  // list when it reloads after a payment or a cancellation.
  const [picked, setPicked] = useState('')
  const [cancelling, setCancelling] = useState(null)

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

  const cancel = async (event) => {
    event.preventDefault()
    if (!cancelling) return
    const { row, note } = cancelling
    setBusy(row.invoiceNumber)
    const resp = await requestAdmin('POST', 'billing/adminCancelInvoice', { invoiceNumber: row.invoiceNumber, note })
    setBusy('')
    if (resp.ok) {
      setNotice('success', `${row.invoiceNumber} cancelled.`)
      setCancelling(null)
      loadRows()
    } else {
      setNotice('error', resp.mess || 'Could not cancel the invoice.')
    }
  }

  const bankMissing = settings && !(settings.bankName && settings.accountName && settings.accountNumber)
  const stateOf = (row) => (row.status === 'paid' ? 'paid' : row.status === 'cancelled' ? 'cancelled' : (Number(row.dueAt) < Date.now() ? 'expired' : 'waiting'))
  const STATE_TAGS = {
    paid: ['good', 'Paid'],
    cancelled: ['', 'Cancelled'],
    expired: ['bad', 'Expired, not paid'],
    waiting: ['warn', 'Waiting for payment'],
  }
  const openRow = rows.find((row) => row.invoiceNumber === picked) || null
  const closePanel = () => { setPicked(''); setPaying(null); setCancelling(null) }

  return (
    <>
      {showInvoices && (
        <Card
          title='Bank transfer invoices'
          description='When a transfer shows in the bank, open the invoice and mark it paid. The subscription starts at once for the months on the invoice and the tenant gets the payment confirmation email.'
          flush
          actions={(
            <>
              {onOpenCompany && <Button small onClick={onOpenCompany}>Company and bank details</Button>}
              <Button small onClick={loadRows} disabled={loading}>{loading ? 'Loading...' : 'Refresh invoices'}</Button>
            </>
          )}
        >
          {bankMissing ? (
            <div className='cax-card-notice'>
              <Notice tone='warn' title='No bank account saved' action={onOpenCompany ? <Button small onClick={onOpenCompany}>Add bank details</Button> : null}>
                Tenants cannot get an invoice until the bank account printed on invoices is set in Settings &gt; Company and bank details.
              </Notice>
            </div>
          ) : null}
          <div className='cax-filters cax-filters-in-card'>
            <Field label='Tenant'>
              <select value={database} onChange={(e) => onDatabaseChange(e.target.value)}>
                <option value=''>All tenants</option>
                {tenants.map((t) => <option key={t.database} value={t.database}>{t.companyName} ({t.database})</option>)}
              </select>
            </Field>
            <Field label='Status'>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value='unpaid'>Waiting for payment</option>
                <option value='paid'>Paid</option>
                <option value='cancelled'>Cancelled</option>
                <option value=''>All</option>
              </select>
            </Field>
          </div>
          {loading && !rows.length ? <Loading label='Loading invoices' rows={4} />
            : !rows.length ? <Empty title='No invoices here'>Change the tenant or status to see other invoices.</Empty>
              : (
                <Paged rows={rows} label='invoices' size={20} sizes={[50]} resetKey={`${status}|${database}`}>{(page) => (
                  <table className='ux-table'>
                    <thead>
                      <tr><th>Invoice</th><th>Tenant</th><th>Database</th><th>Issued</th><th>Valid until</th><th className='is-number'>Months</th><th className='is-number'>Total</th><th className='is-number'>VAT</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {page.map((row) => {
                        const [tone, label] = STATE_TAGS[stateOf(row)]
                        return (
                          <tr key={row.invoiceNumber} className={picked === row.invoiceNumber ? 'is-selected' : ''}>
                            <td data-label='Invoice'><button type='button' className='ux-row-button' onClick={() => { setPaying(null); setCancelling(null); setPicked(row.invoiceNumber) }}>{row.invoiceNumber}</button></td>
                            <td data-label='Tenant'>{row.customer?.name || row.database}</td>
                            <td data-label='Database'>{row.database}</td>
                            <td data-label='Issued'>{when(row.issuedAt)}</td>
                            <td data-label='Valid until'>{when(row.dueAt)}</td>
                            <td data-label='Months' className='is-number'>{row.months}</td>
                            <td data-label='Total' className='is-number'>{naira(row.totalNaira)}</td>
                            <td data-label='VAT' className='is-number'>{naira(row.vatNaira)}</td>
                            <td data-label='Status'><Tag tone={tone}>{label}</Tag></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}</Paged>
              )}
        </Card>
      )}

      {openRow ? (
        <SlideOver
          className='cax-overlay'
          title={openRow.invoiceNumber}
          subtitle={openRow.customer?.name || openRow.database}
          onClose={closePanel}
          footer={!paying && !cancelling ? (
            <>
              <Button onClick={() => open(openRow.invoiceNumber)}>View invoice</Button>
              {openRow.status === 'unpaid' && (
                <>
                  <Button variant='primary' disabled={busy === openRow.invoiceNumber}
                    onClick={() => setPaying({ invoiceNumber: openRow.invoiceNumber, companyName: openRow.customer?.name || openRow.database, totalNaira: openRow.totalNaira, months: openRow.months, paidOn: today(), note: '' })}>
                    Mark paid
                  </Button>
                  <Button variant='danger' disabled={busy === openRow.invoiceNumber} onClick={() => setCancelling({ row: openRow, note: '' })}>Cancel invoice</Button>
                </>
              )}
            </>
          ) : null}
        >
          <div className='cax-stack'>
            <dl className='cax-facts'>
              <div><dt>Status</dt><dd><Tag tone={STATE_TAGS[stateOf(openRow)][0]}>{STATE_TAGS[stateOf(openRow)][1]}</Tag></dd></div>
              <div><dt>Database</dt><dd>{openRow.database}</dd></div>
              <div><dt>Issued</dt><dd>{when(openRow.issuedAt)}</dd></div>
              <div><dt>Valid until</dt><dd>{when(openRow.dueAt)}</dd></div>
              <div><dt>Period</dt><dd>{`${openRow.months} month${openRow.months === 1 ? '' : 's'}`}</dd></div>
              <div><dt>Total</dt><dd>{naira(openRow.totalNaira)}</dd></div>
              <div><dt>VAT included</dt><dd>{naira(openRow.vatNaira)}</dd></div>
              {openRow.status === 'paid' ? <div><dt>Paid</dt><dd>{when(openRow.paidAt)}</dd></div> : null}
              {openRow.paidNote ? <div className='is-wide'><dt>Note</dt><dd>{openRow.paidNote}</dd></div> : null}
            </dl>

            {paying && paying.invoiceNumber === openRow.invoiceNumber && (
              <form onSubmit={markPaid}>
                <Card title={`Mark paid: ${naira(paying.totalNaira)} from ${paying.companyName}`} description={`Only once the transfer is in the account. This starts ${paying.months} month${paying.months === 1 ? '' : 's'} of subscription straight away.`}>
                  <div className='cax-filters'>
                    <Field label='Date the money arrived'>
                      <input type='date' value={paying.paidOn} max={today()} onChange={(e) => setPaying({ ...paying, paidOn: e.target.value })} required />
                    </Field>
                    <Field label='Note' hint='Bank reference, who checked it.'>
                      <input type='text' value={paying.note} maxLength={500} onChange={(e) => setPaying({ ...paying, note: e.target.value })} />
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={busy === paying.invoiceNumber}>{busy === paying.invoiceNumber ? 'Starting subscription...' : 'Confirm payment and start subscription'}</Button>
                    <Button onClick={() => setPaying(null)}>Go back</Button>
                  </div>
                </Card>
              </form>
            )}

            {cancelling && cancelling.row.invoiceNumber === openRow.invoiceNumber && (
              <form onSubmit={cancel}>
                <Card title={`Cancel ${openRow.invoiceNumber}`} description='The tenant can no longer pay this invoice. They can ask for a new one.'>
                  <Field label='Reason' hint='Optional.'>
                    <input type='text' value={cancelling.note} maxLength={500} onChange={(e) => setCancelling({ ...cancelling, note: e.target.value })} />
                  </Field>
                  <div className='cax-form-actions'>
                    <Button variant='danger' type='submit' disabled={busy === openRow.invoiceNumber}>{busy === openRow.invoiceNumber ? 'Cancelling...' : 'Cancel this invoice'}</Button>
                    <Button onClick={() => setCancelling(null)}>Keep invoice</Button>
                  </div>
                </Card>
              </form>
            )}
          </div>
        </SlideOver>
      ) : null}

      {showCompany && (
        <Card
          title='Company and bank details'
          description='Shown on the website footer, the contact and help pages, email footers and every new invoice as soon as they are saved. Invoices already sent keep the details they were sent with.'
        >
          {bankMissing ? <Notice tone='warn'>Tenants cannot get a bank transfer invoice until the bank, account name and account number are filled in below.</Notice> : null}
          {settingsError ? <Notice tone='warn' title='Company details could not be loaded' action={<Button small onClick={loadSettings}>Try again</Button>}>{settingsError}</Notice> : null}
          {!settings && !settingsError ? <Loading label='Loading company details' rows={4} /> : null}
          {settings && (
            <form onSubmit={saveSettings} className='cax-stack'>
              {GROUPS.map((group) => (
                <fieldset className='cax-group' key={group.title}>
                  <legend>{group.title}</legend>
                  <div className='cax-filters'>
                    {group.fields.map(([key, label, placeholder]) => (
                      <Field key={key} label={label}>
                        <input type='text' value={settings[key] || ''} placeholder={placeholder || ''} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} />
                      </Field>
                    ))}
                  </div>
                </fieldset>
              ))}
              <fieldset className='cax-group'>
                <legend>Address and invoice terms</legend>
                <div className='cax-filters'>
                  <Field label='Business address' wide>
                    <input type='text' value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} />
                  </Field>
                  <Field label='VAT rate (%)'>
                    <input type='number' min='0' max='50' step='0.01' value={twoDp(settings.vatRatePercent)} onChange={(e) => setSettings({ ...settings, vatRatePercent: e.target.value })} />
                  </Field>
                  <Field label='Days an invoice stays valid'>
                    <input type='number' min='0' max='90' value={twoDp(settings.dueDays)} onChange={(e) => setSettings({ ...settings, dueDays: e.target.value })} />
                  </Field>
                  <Field label='Note at the foot of each invoice' hint='Optional.' wide>
                    <input type='text' value={settings.note || ''} onChange={(e) => setSettings({ ...settings, note: e.target.value })} />
                  </Field>
                </div>
              </fieldset>
              <div className='cax-form-actions'>
                <Button variant='primary' type='submit' disabled={savingSettings}>{savingSettings ? 'Saving...' : 'Save company details'}</Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {view && <InvoiceViewer invoice={view.invoice} html={view.html} onClose={() => setView(null)} />}
    </>
  )
}

export default InvoicesAdminPanel
