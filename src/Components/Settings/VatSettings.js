import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { VAT_AREAS, VAT_LABELS, VAT_TYPES, vatSettingsOf } from '../../Resources/vatRules'
import { twoDp } from '../../Resources/twoDp'
import VatChoices from './VatChoices'
import { Button, Card, Dialog, Field, LoadFailed, Loading, Notice, SectionHead, Switch, TableRoom } from '../Shared/ui/kit'

const naira = (value) => `₦${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
const ACCOUNT_HINTS = {
    output: 'VAT charged on sales, until the month is filed.',
    input: 'VAT paid on purchases that you claim back.',
    payable: 'What a filed return says you owe, until it is paid.',
    withheld: 'VAT a customer kept back and paid to the tax office for you.',
    withheldOwed: 'VAT you kept back from a vendor and still have to pay over.',
}
const dayAfter = (day) => { const next = new Date(`${day}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); return next.toISOString().slice(0, 10) }
// Today's sales already in the books carry no VAT, so it starts tomorrow then.
const start = (settings, today, postedToday) => ({
    ...settings, startsOn: settings.startsOn && (settings.enabled || settings.startsOn > today) ? settings.startsOn : postedToday ? dayAfter(today) : today, claimShare: String(settings.claimShare),
    rates: settings.rates.map((rate) => ({ ...rate, rate: String(rate.rate) })),
    accounts: Object.fromEntries(Object.entries(settings.accounts).map(([key, code]) => [key, String(code || '')])),
})

/**
 * How VAT works in this workspace (wageserver Vat/vat.js, admin only): when it
 * starts, the rates, what carries VAT where there is no product to say, how
 * much is claimed back, and the accounts it is posted to. Products, customers
 * and vendors each carry their own choice on their own page.
 */
const VatSettings = ({ isAdmin }) => {
    const { fetchServer, server, setSettings, company, companyRecord, getSettings, setAlert, setAlertState, setAlertTimeout, enabledModules } = useContext(ContextProvider)
    const [data, setData] = useState(null)
    const [form, setForm] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [asking, setAsking] = useState(false)

    const ask = (path, body = {}) => Promise.resolve(fetchServer('POST', body, `vat/${path}`, server)).catch(() => null)
    const load = async () => {
        const resp = await ask('setup')
        if (!resp?.ok) { setFailed(resp?.mess || 'The VAT set-up could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
        setForm(start(vatSettingsOf(resp.settings), resp.today, resp.postedToday))
    }
    useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

    const head = <SectionHead title='VAT' description='When VAT is charged, at what rate, how it is claimed back, and the accounts it is posted to. Products, customers and vendors each carry their own VAT choice.' />
    if (!isAdmin) return <>{head}<Notice tone='warn' title='Admins only'>Only a workspace admin can change how VAT is set up.</Notice></>
    if (failed) return <>{head}<Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></>
    if (!form) return <>{head}<Card><Loading label='Loading the VAT set-up' rows={4} /></Card></>

    const was = data.settings
    const set = (changes) => setForm((now) => ({ ...now, ...changes }))
    const setRate = (at, changes) => set({ rates: form.rates.map((rate, index) => (index === at ? { ...rate, ...changes } : rate)) })
    const save = async (enabled = form.enabled) => {
        setBusy(true)
        setProblem('')
        const resp = await ask('save', { ...form, enabled, claimShare: Number(form.claimShare), rates: form.rates.map((rate) => ({ ...rate, rate: Number(rate.rate) })) })
        setBusy(false)
        setAsking(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'The set-up was not saved. Check the connection and try again.'); return }
        setAlertState('success'); setAlert(resp.mess); setAlertTimeout(5000)
        // Shown at once; the saved copy follows.
        if (setSettings) setSettings((all) => [...(all || []).filter((entry) => entry?.name !== 'vat'), resp.setting])
        getSettings(company, companyRecord)
        load()
    }
    const areas = VAT_AREAS.filter((area) => !area.module || (enabledModules || []).includes(area.module))
    const areaField = (area) => (
        <Field key={area.key} label={area.label}>
            <select value={form.areas[area.key]} disabled={busy} onChange={(event) => set({ areas: { ...form.areas, [area.key]: event.target.value } })}>
                {VAT_TYPES.map((type) => <option key={type} value={type}>{VAT_LABELS[type]}</option>)}
            </select>
        </Field>
    )
    const saveButton = <Button variant='primary' disabled={busy} onClick={() => save()}>{busy ? 'Saving...' : was.enabled ? 'Save changes' : 'Save and turn VAT on'}</Button>

    return (
        <>
            {head}
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            <Card title='Charge VAT'>
                <Switch
                    label={was.enabled ? `On since ${was.startsOn}` : form.enabled ? 'Ready to turn on. Fill in the rest, then save.' : 'Off: records carry no VAT'}
                    hint={was.enabled ? 'Every sale, purchase and expense dated from that day shows its VAT and posts it to the VAT accounts.' : 'What is already posted stays as it is. Your products count as VAT inclusive at 7.5% until you change them, so prices at the till do not move.'}
                    checked={form.enabled}
                    disabled={busy}
                    onChange={(event) => (was.enabled && !event.target.checked ? setAsking(true) : set({ enabled: event.target.checked }))}
                />
                {!was.enabled && data.size.small ? (
                    <div className='ux-message'><Notice title='You may be a small business under the Act'>
                        In the last twelve months this workspace recorded {naira(data.size.turnover)} of income and holds {naira(data.size.assets)} of fixed assets. A business with income of ₦50,000,000 or less and fixed assets under ₦250,000,000 does not have to charge VAT, unless it gives professional services. It may still choose to.
                    </Notice></div>
                ) : null}
                {was.enabled && data.size.small ? <p className='ux-note'>This workspace is within the small business limits, so charging VAT is your choice unless you give professional services.</p> : null}
                {form.enabled ? (
                    <div className='settings-fields'>
                        <Field label='VAT starts on' hint={!was.enabled && data.postedToday ? `Tomorrow or later, because ${data.postedToday} ${data.postedToday === 1 ? 'record is' : 'records are'} already posted today without VAT.` : 'Today or later. Earlier records are already posted without VAT.'}><input type='date' value={form.startsOn} min={was.enabled ? undefined : data.postedToday ? dayAfter(data.today) : data.today} disabled={busy} onChange={(event) => set({ startsOn: event.target.value })} /></Field>
                        <Field label='Your tax ID' hint='Printed on every invoice and receipt, as the law asks.'><input value={form.taxId} maxLength={40} disabled={busy} onChange={(event) => set({ taxId: event.target.value })} /></Field>
                        <Field label='Business registration number' hint='Your CAC number. Printed beside the tax ID.'><input value={form.registrationNo} maxLength={40} disabled={busy} onChange={(event) => set({ registrationNo: event.target.value })} /></Field>
                    </div>
                ) : null}
            </Card>
            {form.enabled ? (
                <>
                    <Card className='settings-gap' title='Rates' description='Nigeria charges 7.5%. Products follow the standard rate unless another is chosen on them. Zero rated and exempt are choices on the product and need no rate here.'>
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Name</th><th className='is-number'>Rate %</th><th aria-label='Remove' /></tr></thead>
                                <tbody>{form.rates.map((rate, index) => (
                                    <tr key={rate.code || index}>
                                        <td><input className='ux-input' aria-label={`Name of rate ${index + 1}`} value={rate.name} maxLength={60} disabled={busy} onChange={(event) => setRate(index, { name: event.target.value })} /></td>
                                        <td className='is-number'><input className='ux-input' type='number' min='0' max='100' step='any' inputMode='decimal' aria-label={`Percentage of rate ${index + 1}`} value={twoDp(rate.rate)} disabled={busy} onChange={(event) => setRate(index, { rate: event.target.value })} /></td>
                                        <td>{rate.code === 'standard' ? <span className='ux-muted'>Used by default</span> : <Button small variant='quiet' disabled={busy} onClick={() => set({ rates: form.rates.filter((_, at) => at !== index) })}>Remove</Button>}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                        <Button small disabled={busy || form.rates.length >= 20} onClick={() => set({ rates: [...form.rates, { code: '', name: '', rate: '' }] })}>Add a rate</Button>
                    </Card>
                    <VatChoices />
                    <Card className='settings-gap' title='Sales with no product' description='A product says its own VAT. These cover what is charged without one.' actions={<Button small disabled={busy || areas.every((area) => form.areas[area.key] === area.usual)} onClick={() => set({ areas: Object.fromEntries(VAT_AREAS.map((area) => [area.key, area.usual])) })}>Use the usual answers</Button>}>
                        <div className='settings-fields'>{areas.filter((area) => area.side === 'sale').map(areaField)}</div>
                    </Card>
                    <Card className='settings-gap' title='Purchases and VAT claimed back' description='What a new bill or expense starts with when its expense account has no VAT choice. Whoever enters it can choose another answer, because VAT can only be claimed where the vendor charged it.'>
                        <div className='settings-fields'>{areas.filter((area) => area.side === 'purchase').map(areaField)}</div>
                        <Switch label='Claim back VAT paid on purchases' hint={form.claimInput ? 'VAT on a purchase goes to its own account and lowers what you pay. The cost of what you bought leaves it out.' : 'VAT paid stays part of the cost of what you bought.'} checked={form.claimInput} disabled={busy} onChange={(event) => set({ claimInput: event.target.checked })} />
                        {form.claimInput ? (
                            <div className='settings-fields'><Field label='Share you may claim, %' hint='100 if everything you sell carries VAT or is zero rated. If part of your sales is exempt, enter the share that is not. The rest stays in the cost.'><input type='number' min='0' max='100' step='any' inputMode='decimal' value={twoDp(form.claimShare)} disabled={busy} onChange={(event) => set({ claimShare: event.target.value })} /></Field></div>
                        ) : null}
                    </Card>
                    <Card className='settings-gap' title='Accounts' description='Left on Make one for me, the account is added to your chart of accounts when you save.'>
                        <div className='settings-fields'>
                            {data.accounts.map((account) => (
                                <Field key={account.key} label={account.name} hint={ACCOUNT_HINTS[account.key]}>
                                    <select value={form.accounts[account.key] || ''} disabled={busy} onChange={(event) => set({ accounts: { ...form.accounts, [account.key]: event.target.value } })}>
                                        {was.accounts?.[account.key] ? null : <option value=''>Make one for me</option>}
                                        {(data.choices[account.category] || []).map((choice) => <option key={choice.code} value={String(choice.code)}>{choice.code} {choice.name}</option>)}
                                    </select>
                                </Field>
                            ))}
                        </div>
                    </Card>
                    <div className='settings-gap'>{saveButton}</div>
                </>
            ) : null}
            {asking ? (
                <Dialog title='Stop charging VAT?' onClose={() => setAsking(false)} footer={<><Button disabled={busy} onClick={() => setAsking(false)}>Keep it on</Button><Button variant='danger' disabled={busy} onClick={() => { set({ enabled: false }); save(false) }}>{busy ? 'Saving...' : 'Turn VAT off'}</Button></>}>
                    <p>New records carry no VAT from now on. What is already posted stays, and months not filed yet still have to be filed from Journals, VAT.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default VatSettings
