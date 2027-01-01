import { useContext, useEffect, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadCompanyFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { RECEIPT_DEFAULTS, RECEIPT_TYPES, designsFrom, receiptHtml } from '../../Resources/receiptPrint'
import { useVat } from '../Shared/vat'
import { vatInOrder } from '../../Resources/vatRules'
import { fitsIndustry } from '../Shared/industryFit'
import { Button, Card, Field, Notice, SectionHead, Switch, Tabs } from '../Shared/ui/kit'

// How each kind of slip prints on the till's receipt printer. Saved by an
// admin through /settings/saveReceiptDesigns, which checks every value.

const DETAILS = [
    ['showName', 'Company name'],
    ['showAddress', 'Address'],
    ['showPhone', 'Phone'],
    ['showEmail', 'Email'],
    ['showOrderNumber', 'Order number'],
    ['showTable', 'Table and sales point'],
    ['showHandler', 'Who served'],
    ['showDate', 'Date and time'],
    ['showPrices', 'Prices and total'],
]

const SAMPLE = {
    orderNumber: '1042',
    table: 'Table 4',
    place: 'main bar',
    handler: 'Ada Obi (ada@example.com)',
    date: new Date(2026, 11, 22, 19, 45).toLocaleString(),
    items: [
        { name: 'Grilled fish', quantity: 1, total: 6500 },
        { name: 'Fried plantain', quantity: 2, total: 2400 },
        { name: 'Bottled water', quantity: 3, total: 1500 },
    ],
    total: 10400,
    payments: [{ label: 'CASH', amount: 5000 }, { label: 'MONIEPOINT', amount: 5400, receipt: '4411' }],
    change: 0,
    paid: 10400,
}

// The same slip from a shop: no tables, and nothing off a grill.
const SHOP_SAMPLE = {
    ...SAMPLE,
    table: 'Till 1',
    place: 'main shop',
    items: [
        { name: 'First item', quantity: 1, total: 6500 },
        { name: 'Second item', quantity: 2, total: 2400 },
        { name: 'Third item', quantity: 3, total: 1500 },
    ],
}

const ReceiptSettings = ({ isAdmin }) => {
    const { enabledModules, settings, fetchServer, server, company, companyRecord, centralCompany, getSettings, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const vat = useVat()
    const saved = useMemo(() => designsFrom(settings), [settings])
    const [type, setType] = useState('payment')
    const [designs, setDesigns] = useState({})
    const [busy, setBusy] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [problem, setProblem] = useState('')

    // The form starts from what is saved, over the defaults, and starts again
    // whenever a save from any device arrives.
    useEffect(() => {
        setDesigns(Object.fromEntries(RECEIPT_TYPES.map(({ key }) => [key, { ...RECEIPT_DEFAULTS[key], ...(saved[key] || {}) }])))
    }, [saved])

    // Kitchen and bar slips only where food is served, and shops have tills.
    const servesFood = fitsIndustry(centralCompany, enabledModules).part('receipts:kitchen')
    const slips = RECEIPT_TYPES.filter(({ key }) => servesFood || !['kitchen', 'bar'].includes(key))
    const sample = servesFood ? SAMPLE : SHOP_SAMPLE
    const design = designs[type] || RECEIPT_DEFAULTS[type]
    const set = (key, value) => setDesigns((all) => ({ ...all, [type]: { ...(all[type] || RECEIPT_DEFAULTS[type]), [key]: value } }))
    const changed = JSON.stringify(designs) !== JSON.stringify(Object.fromEntries(RECEIPT_TYPES.map(({ key }) => [key, { ...RECEIPT_DEFAULTS[key], ...(saved[key] || {}) }])))

    const companyForPreview = {
        name: centralCompany?.name || companyRecord?.name || 'Your company',
        address: [centralCompany?.address, centralCompany?.city, centralCompany?.state].filter(Boolean).join(', '),
        phone: centralCompany?.phone || '',
        email: centralCompany?.email || '',
        logoUrl: centralCompany?.logoUrl || companyRecord?.logoUrl || '',
        fileBase: server,
    }
    const sampleVat = vat.on ? { ...vatInOrder({ items: sample.items.map((item) => ({ salesPrice: item.total, quantity: 1 })), total: sample.total, productOf: () => null, settings: vat.settings }), taxId: vat.settings.taxId, registrationNo: vat.settings.registrationNo } : null
    const preview = receiptHtml(design, companyForPreview, type === 'kitchen' || type === 'bar' ? { ...sample, payments: [] } : { ...sample, vat: sampleVat })

    // Changes show in the preview at once, which read as saved: no workspace
    // had a saved design while people believed they had set one. The page
    // says so while there are changes, and the browser asks before leaving.
    useEffect(() => {
        if (!changed || !isAdmin) return undefined
        const hold = (event) => { event.preventDefault(); event.returnValue = '' }
        window.addEventListener('beforeunload', hold)
        return () => window.removeEventListener('beforeunload', hold)
    }, [changed, isAdmin])

    const tell = (message, state = 'error', ms = 5000) => { setAlertState(state); setAlert(message); setAlertTimeout(ms) }

    const pickLogo = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
            setProblem('Choose a JPG, PNG, GIF or WebP picture for the logo.')
            return
        }
        setProblem('')
        setUploading(true)
        try {
            const res = await uploadCompanyFile(file, `${company}/Company Assets/Receipt Logos`, Date.now(), company, 'CompanyProfiles', server, 'receipt-logo')
            const fileId = res?.imgId || res?.fileId || res?.id || ''
            if (res?.err || res?.mess || !fileId) throw new Error(res?.mess || 'The picture did not upload.')
            setDesigns((all) => ({ ...all, [type]: { ...(all[type] || RECEIPT_DEFAULTS[type]), logo: 'custom', logoFile: fileId } }))
            tell('Logo uploaded. Press Save receipt designs to keep it.', 'success', 4000)
        } catch (error) {
            setProblem(`${error.message} Check the connection and choose the picture again.`)
        } finally {
            setUploading(false)
        }
    }

    const save = async () => {
        setBusy(true)
        setProblem('')
        try {
            const resp = await fetchServer('POST', { designs }, 'settings/saveReceiptDesigns', server)
            if (!resp || resp.err || resp.ok === false) {
                setProblem(resp?.mess || 'The receipt designs were not saved. Check the connection and press Save receipt designs again.')
                return
            }
            tell(resp.mess || 'Receipt designs saved.', 'success', 3000)
            getSettings(company, companyRecord)
        } finally {
            setBusy(false)
        }
    }

    const about = RECEIPT_TYPES.find((entry) => entry.key === type)?.about

    return (
        <>
            <SectionHead
                sticky
                title='Receipts'
                description='How each slip prints on the receipt printer: the logo, which details show, the header and footer, and the paper width.'
                actions={isAdmin ? <Button variant='primary' onClick={save} disabled={busy || uploading || !changed}>{busy ? 'Saving...' : 'Save receipt designs'}</Button> : null}
            />
            {!isAdmin ? <Notice tone='warn' title='Admins only'>Only a workspace admin can change how receipts print. The preview shows the design in use.</Notice> : null}
            {problem ? <Notice tone='bad' title='Not done'>{problem}</Notice> : null}
            {isAdmin && changed ? (
                <Notice tone='warn' title='Not saved yet' action={<Button small variant='primary' onClick={save} disabled={busy || uploading}>{busy ? 'Saving...' : 'Save receipt designs'}</Button>}>
                    The tills still print the last saved designs. Press Save receipt designs to use these changes.
                </Notice>
            ) : null}
            <Tabs label='Kind of slip' items={slips.map(({ key, label }) => ({ key, label }))} value={type} onChange={setType} />
            <div className='rcpt-layout'>
                <div className='rcpt-form'>
                    <Card title='Logo' description={about}>
                        <div className='ux-grid'>
                            <Field label='Logo on this slip'>
                                <select value={design.logo} disabled={!isAdmin} onChange={(e) => set('logo', e.target.value)}>
                                    <option value='company'>Company logo (Company Profile)</option>
                                    <option value='custom' disabled={!design.logoFile}>A logo for this slip only</option>
                                    <option value='none'>No logo</option>
                                </select>
                            </Field>
                            <Field label='Logo size'>
                                <select value={design.logoSize} disabled={!isAdmin || design.logo === 'none'} onChange={(e) => set('logoSize', e.target.value)}>
                                    <option value='small'>Small</option>
                                    <option value='medium'>Medium</option>
                                    <option value='large'>Large</option>
                                </select>
                            </Field>
                            {isAdmin ? (
                                <Field label='Upload a logo for this slip' hint='JPG, PNG, GIF or WebP. It prints in black and white.'>
                                    <input type='file' accept='image/png,image/jpeg,image/gif,image/webp' disabled={uploading} onChange={pickLogo} />
                                </Field>
                            ) : null}
                        </div>
                        {uploading ? <p className='ux-note'>Uploading the logo...</p> : null}
                    </Card>
                    <Card title='Texts'>
                        <div className='ux-grid'>
                            <Field label='Title'><input value={design.title || ''} maxLength={60} disabled={!isAdmin} onChange={(e) => set('title', e.target.value)} /></Field>
                            <Field label='Above the title' hint='Up to 300 characters. A new line prints as a new line.' wide>
                                <textarea rows={2} value={design.header || ''} maxLength={300} disabled={!isAdmin} placeholder='For example: Open daily, 8am to 11pm' onChange={(e) => set('header', e.target.value)} />
                            </Field>
                            <Field label='At the bottom' hint='Up to 300 characters.' wide>
                                <textarea rows={2} value={design.footer || ''} maxLength={300} disabled={!isAdmin} placeholder='For example: Thank you for your business!' onChange={(e) => set('footer', e.target.value)} />
                            </Field>
                        </div>
                    </Card>
                    <Card title='What prints'>
                        <div className='rcpt-switches'>
                            {DETAILS.map(([key, label]) => (
                                <Switch key={key} label={key === 'showTable' && !servesFood ? 'Till and sales point' : label} checked={!!design[key]} disabled={!isAdmin} onChange={(e) => set(key, e.target.checked)} />
                            ))}
                            {type === 'payment' ? <Switch label='How it was paid' hint='Each payment method, its amount and receipt number.' checked={!!design.showPayments} disabled={!isAdmin} onChange={(e) => set('showPayments', e.target.checked)} /> : null}
                            <Switch label='Tax line' hint={vat.on ? 'VAT is set up, so every receipt and bill shows the VAT on the order and your tax ID.' : 'The tax inside the total, worked out from the rate.'} checked={vat.on || !!design.showTax} disabled={!isAdmin || !design.showPrices || vat.on} onChange={(e) => set('showTax', e.target.checked)} />
                        </div>
                        {design.showTax && design.showPrices && !vat.on ? (
                            <div className='ux-grid'>
                                <Field label='Tax name'><input value={design.taxLabel || ''} maxLength={30} disabled={!isAdmin} onChange={(e) => set('taxLabel', e.target.value)} /></Field>
                                <Field label='Tax rate (%)'><input type='number' min={0} max={50} step={0.01} value={design.taxRate ?? ''} disabled={!isAdmin} onChange={(e) => set('taxRate', e.target.value === '' ? 0 : Number(e.target.value))} /></Field>
                            </div>
                        ) : null}
                    </Card>
                    <Card title='Printing'>
                        <div className='ux-grid'>
                            <Field label='Paper width'>
                                <select value={design.paper} disabled={!isAdmin} onChange={(e) => set('paper', e.target.value)}>
                                    <option value='80mm'>80mm</option>
                                    <option value='58mm'>58mm</option>
                                </select>
                            </Field>
                            <Field label='Text size'>
                                <select value={design.textSize} disabled={!isAdmin} onChange={(e) => set('textSize', e.target.value)}>
                                    <option value='normal'>Normal</option>
                                    <option value='large'>Large</option>
                                </select>
                            </Field>
                            <Field label='Copies each time'>
                                <select value={design.copies} disabled={!isAdmin} onChange={(e) => set('copies', Number(e.target.value))}>
                                    <option value={1}>1</option>
                                    <option value={2}>2</option>
                                    <option value={3}>3</option>
                                </select>
                            </Field>
                        </div>
                    </Card>
                </div>
                <Card title='Preview' description='Sample figures, at the chosen paper width.' className='rcpt-preview'>
                    <iframe title={`Preview of the ${type} slip`} className={`rcpt-frame is-${design.paper}`} srcDoc={preview} sandbox='' />
                </Card>
            </div>
        </>
    )
}

export default ReceiptSettings
