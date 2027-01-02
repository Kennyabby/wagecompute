import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Field, LoadFailed, Loading, Notice, SectionHead, Switch } from '../Shared/ui/kit'

/**
 * Whether goods are received first and invoiced after (wageserver
 * Purchase/purchaseSteps.js, admin only).
 */
const PurchaseSettings = ({ isAdmin, modules = ['purchase'] }) => (
    <>
        {modules.includes('purchase') ? <GoodsSteps isAdmin={isAdmin} /> : null}
        {modules.includes('assets') && isAdmin ? <AssetSteps alone={!modules.includes('purchase')} /> : null}
    </>
)

const GoodsSteps = ({ isAdmin }) => {
    const { fetchServer, server, company, companyRecord, getSettings, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const [data, setData] = useState(null)
    const [form, setForm] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const ask = (path, body = {}) => Promise.resolve(fetchServer('POST', body, `purchase/steps/${path}`, server)).catch(() => null)
    const load = async () => {
        const resp = await ask('setup')
        if (!resp?.ok) { setFailed(resp?.mess || 'The purchase settings could not be loaded. Check the connection and try again.'); return }
        setFailed(''); setData(resp); setForm({ enabled: resp.settings.enabled, account: String(resp.settings.account || '') })
    }
    useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async () => {
        setBusy(true); setProblem('')
        const resp = await ask('save', { enabled: form.enabled, account: Number(form.account) || 0 })
        setBusy(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'The settings could not be saved. Check the connection and try again.'); return }
        setAlertState('success'); setAlert(resp.mess); setAlertTimeout(6000)
        getSettings?.(company, companyRecord)
        load()
    }
    const head = <SectionHead title='Purchases' description='Whether goods are received and invoiced in one step or two, and the account they wait on in between.' />
    if (!isAdmin) return <>{head}<Notice tone='warn' title='Admins only'>Only a workspace admin can change how purchases work.</Notice></>
    if (failed) return <>{head}<Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></>
    if (!form) return <>{head}<Card><Loading label='Loading the purchase settings' rows={3} /></Card></>
    const changed = form.enabled !== data.settings.enabled || form.account !== String(data.settings.account || '')
    return (
        <>
            {head}
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            <Card>
                <Switch label='Receive goods first, and record the invoice after' hint='Goods come in at the cost expected. Nothing is owed until the invoice is recorded, and the invoice says what they really cost.' checked={form.enabled} disabled={busy} onChange={(event) => setForm((was) => ({ ...was, enabled: event.target.checked }))} />
                <Field label='Account for goods received and not invoiced' wide hint='What is in stock with no invoice yet. Left empty, one is added to the chart of accounts.'>
                    <select value={form.account} disabled={busy} onChange={(event) => setForm((was) => ({ ...was, account: event.target.value }))}>
                        <option value=''>Add one for me</option>
                        {data.accounts.map((account) => <option key={account.code} value={account.code}>{account.name} ({account.code})</option>)}
                    </select>
                </Field>
                {form.enabled ? (
                    <Notice title='Who may do each step'>
                        Under Team Access, a login can be given Receive goods, Record purchase invoices, or both steps for the same goods. Without the third, whoever received the goods cannot invoice them, so two people take part. Admins may do all of it.
                    </Notice>
                ) : <Notice title='One step'>Receiving the goods also records what is owed for them, as it always has.{data.vatOn ? ' With VAT on, a vendor bill is posted at the same time, so the VAT can be claimed.' : ''}</Notice>}
                {!form.enabled && data.waiting ? <div className='ux-message'><Notice tone='warn' title={`${data.waiting} ${data.waiting === 1 ? 'purchase is' : 'purchases are'} waiting for an invoice`}>Turning this off leaves them waiting. Each still needs its invoice before it can be paid.</Notice></div> : null}
                <div className='ux-actions'><Button variant='primary' disabled={busy || !changed} onClick={save}>{busy ? 'Saving...' : 'Save purchase settings'}</Button></div>
            </Card>
            <p className='ux-note'>Purchases received before this is turned on stay as they are: received and invoiced together, by whoever received them.</p>
        </>
    )
}

/** Whether assets are bought through orders (wageserver Assets/assetOrders.js, admin only). */
const AssetSteps = ({ alone }) => {
    const { fetchServer, server, company, companyRecord, getSettings, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const [data, setData] = useState(null)
    const [form, setForm] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const ask = (path, body = {}) => Promise.resolve(fetchServer('POST', body, `assets/orders/${path}`, server)).catch(() => null)
    const load = async () => {
        const resp = await ask('setup')
        if (!resp?.ok) { setFailed(resp?.mess || 'The asset settings could not be loaded. Check the connection and try again.'); return }
        setFailed(''); setData(resp); setForm({ enabled: resp.settings.enabled, account: String(resp.settings.account || '') })
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async () => {
        setBusy(true); setProblem('')
        const resp = await ask('save', { enabled: form.enabled, account: Number(form.account) || 0 })
        setBusy(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'The settings could not be saved. Check the connection and try again.'); return }
        setAlertState('success'); setAlert(resp.mess); setAlertTimeout(6000)
        getSettings?.(company, companyRecord)
        load()
    }
    const changed = form && (form.enabled !== data.settings.enabled || form.account !== String(data.settings.account || ''))
    return (
        <>
            {alone ? <SectionHead title='Purchases' description='How assets are bought.' /> : null}
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            <Card title='Assets' description='Equipment, vehicles and furniture kept in the asset register.'>
                {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !form ? <Loading label='Loading the asset settings' rows={2} /> : (
                    <>
                        <Switch label='Buy assets through orders' hint='Someone asks for it, it is approved and ordered, then received at the cost expected. The invoice gives the actual cost, payments go on it in full or in parts, and depreciation starts once it is put into use.' checked={form.enabled} disabled={busy} onChange={(event) => setForm((was) => ({ ...was, enabled: event.target.checked }))} />
                        <Field label='Account for assets received and not invoiced' wide hint='Left empty, it is the one goods use, or a new one in the chart of accounts.'>
                            <select value={form.account} disabled={busy} onChange={(event) => setForm((was) => ({ ...was, account: event.target.value }))}>
                                <option value=''>Choose it for me</option>
                                {data.accounts.map((account) => <option key={account.code} value={account.code}>{account.name} ({account.code})</option>)}
                            </select>
                        </Field>
                        {form.enabled ? <Notice title='Who may do each step'>Anyone with Assets may ask for one, and the approval rules for assets decide who approves. Ordering, receiving and recording invoices are permissions under Team Access, Assets. Without the one for both steps, whoever received an asset cannot invoice it, or book one on a vendor&apos;s account directly.</Notice> : <Notice title='One step'>An asset is entered straight into the register, received and invoiced together, as it always has been.</Notice>}
                        <div className='ux-actions'><Button variant='primary' disabled={busy || !changed} onClick={save}>{busy ? 'Saving...' : 'Save asset settings'}</Button></div>
                    </>
                )}
            </Card>
        </>
    )
}

export default PurchaseSettings
