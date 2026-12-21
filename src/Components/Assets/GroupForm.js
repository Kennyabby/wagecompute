import { useState } from 'react'
import { Button, Field, Notice, SlideOver } from '../Shared/ui/kit'
import { accountsIn } from '../BusinessPartners/partnerFields'
import { METHODS } from './assetFields'
import { twoDp } from '../../Resources/twoDp'

const ACCOUNTS = [
    { key: 'fixedAssetAccount', label: 'Asset account', sections: ['Assets'], note: 'Where the cost sits while the asset is in use.' },
    { key: 'accumulatedDepreciationAccount', label: 'Depreciation so far', sections: ['Assets'], note: 'Builds up each month and is taken off the cost.' },
    { key: 'depreciationExpenseAccount', label: 'Depreciation expense', sections: ['Expenses'], note: 'The monthly charge in the profit and loss.' },
    { key: 'payableAccount', label: 'Owed to vendor', sections: ['Liabilities'], note: 'What is still owed when it is bought on credit.' },
    { key: 'disposalGainAccount', label: 'Gain on disposal', sections: ['Revenue'], note: 'When it sells for more than its book value.' },
    { key: 'disposalLossAccount', label: 'Loss on disposal', sections: ['Expenses'], note: 'When it sells for less than its book value.' },
]

/**
 * An asset group: how its assets depreciate, and the accounts they post to.
 * An account left blank comes from Settings, Accounting. Changing a group
 * does not move assets already posted, which keep the accounts they were
 * posted with.
 */
const GroupForm = ({ start = null, chartOfAccounts, busy, problem, onSave, onClose }) => {
    const [fields, setFields] = useState(() => ({
        name: start?.name || '',
        description: start?.description || '',
        depreciationMethod: start?.depreciationMethod || 'straight-line',
        usefulLifeMonths: String(start?.usefulLifeMonths || 60),
        annualDepreciationRate: String(start?.annualDepreciationRate ?? 20),
        residualRate: String(start?.residualRate ?? 0),
        ...Object.fromEntries(ACCOUNTS.map((account) => [account.key, start?.[account.key] ? String(start[account.key]) : ''])),
    }))
    const [tried, setTried] = useState(false)
    const set = (name) => (event) => setFields((was) => ({ ...was, [name]: event.target.value }))
    const life = Number(fields.usefulLifeMonths)
    const rate = Number(fields.annualDepreciationRate)
    const residual = Number(fields.residualRate)
    const wrong = [
        !fields.name.trim() ? 'Give the group a name.' : '',
        !(life >= 1 && life <= 1200) ? 'Useful life has to be between 1 and 1200 months.' : '',
        !(rate >= 0 && rate <= 100) ? 'The yearly rate has to be between 0 and 100 percent.' : '',
        !(residual >= 0 && residual < 100) ? 'The residual value has to be at least 0 and under 100 percent.' : '',
    ].filter(Boolean)
    const submit = () => {
        setTried(true)
        if (wrong.length || busy) return
        onSave({ ...fields, _id: start?._id, usefulLifeMonths: life, annualDepreciationRate: rate, residualRate: residual })
    }

    return (
        <SlideOver
            wide
            className='ast-form'
            title={start?._id ? `Change ${start.name}` : 'New asset group'}
            subtitle='Assets already posted keep the accounts they were posted with.'
            onClose={() => { if (!busy) onClose() }}
            footer={<><Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy} onClick={submit}>{busy ? 'Saving...' : 'Save group'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            <div className='ast-fields'>
                <Field label='Name'><input value={fields.name} maxLength={80} onChange={set('name')} /></Field>
                <Field label='Method' hint={METHODS.find((method) => method.key === fields.depreciationMethod)?.note}>
                    <select value={fields.depreciationMethod} onChange={set('depreciationMethod')}>
                        {METHODS.map((method) => <option key={method.key} value={method.key}>{method.label}</option>)}
                    </select>
                </Field>
                <Field label='Useful life, in months'><input type='number' min='1' max='1200' step='1' value={twoDp(fields.usefulLifeMonths)} onChange={set('usefulLifeMonths')} /></Field>
                <Field label='Yearly rate, percent' hint='Used by reducing balance.'><input type='number' min='0' max='100' step='any' value={twoDp(fields.annualDepreciationRate)} onChange={set('annualDepreciationRate')} /></Field>
                <Field label='Residual value, percent of cost'><input type='number' min='0' max='99' step='any' value={twoDp(fields.residualRate)} onChange={set('residualRate')} /></Field>
                <Field label='Description' wide><textarea rows={2} value={fields.description} maxLength={500} onChange={set('description')} /></Field>
            </div>
            <h3 className='ast-heading'>Accounts</h3>
            <p className='ux-note ast-note'>Leave one blank to use the account set under Settings, Accounting.</p>
            <div className='ast-fields'>
                {ACCOUNTS.map((account) => {
                    const choices = accountsIn(chartOfAccounts, account.sections)
                    const value = fields[account.key]
                    return (
                        <Field key={account.key} label={account.label} hint={account.note}>
                            <select value={value} onChange={set(account.key)}>
                                <option value=''>From Settings, Accounting</option>
                                {choices.map((entry) => <option key={entry['g/l code']} value={String(entry['g/l code'])}>{entry.name} ({entry['g/l code']})</option>)}
                                {value && !choices.some((entry) => String(entry['g/l code']) === value) ? <option value={value}>{value} (not under {account.sections.join(' or ')})</option> : null}
                            </select>
                        </Field>
                    )
                })}
            </div>
            {tried && wrong.length ? wrong.map((text) => <p key={text} className='ast-error' role='alert'>{text}</p>) : null}
        </SlideOver>
    )
}

export default GroupForm
