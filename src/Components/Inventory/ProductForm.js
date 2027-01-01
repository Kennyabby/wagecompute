import { useEffect, useMemo, useState } from 'react'
import { Button, Field, Notice, Picture, SlideOver, TableRoom } from '../Shared/ui/kit'
import { POLICY_HELP, levelsByPlace, money, nameOf, pictureOf, totalOf } from './inventoryFields'
import { twoDp } from '../../Resources/twoDp'
import { VatRate, VatSelect, useVat } from '../Shared/vat'

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const IMAGE_MAX = 2 * 1024 * 1024

const blank = (places) => ({
    name: '', type: 'goods', category: '', salesUom: 'pcs', purchaseUom: 'pcs', barcode: '', salesPrice: '', vipPrice: '', shortRestPrice: '', costPrice: '',
    vatType: '', purchaseVatType: '', vatCode: '', markUp: '', stockPolicy: 'average', restockLevel: '', restockLevels: {}, reorderQty: '', preferredVendorId: '',
    buyTo: (places.find((p) => p.buys) || {}).name || '', productionNotes: '',
    productionSetup: { defaultOrderType: 'production', defaultOutputWarehouse: '', sourceLocation: '', batchSize: '' },
})

const asText = (value) => (value === undefined || value === null ? '' : String(value))

const ProductForm = ({ fit, start, snap, vendors, busy, problem, onSave, onAddVendor, onImage, onRemoveImage, onClose }) => {
    const places = snap.places || []
    const [form, setForm] = useState(() => {
        if (!start) return blank(places)
        const was = blank(places)
        Object.keys(was).forEach((key) => { if (start[key] !== undefined && start[key] !== null) was[key] = typeof was[key] === 'string' ? asText(start[key]) : start[key] })
        // Products saved before VAT was set up count as inclusive.
        if (!was.vatType && start.i_d) was.vatType = 'inclusive'
        was.restockLevels = levelsByPlace(start.restockLevels)
        was.productionSetup = { ...was.productionSetup, ...(start.productionSetup || {}) }
        return was
    })
    const { settings: vat } = useVat()
    const [file, setFile] = useState(null)
    const [fileProblem, setFileProblem] = useState('')
    const preview = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file])
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const setLevel = (place) => (event) => setForm((was) => ({ ...was, restockLevels: { ...was.restockLevels, [place]: event.target.value } }))
    const setMaking = (name) => (event) => setForm((was) => ({ ...was, productionSetup: { ...was.productionSetup, [name]: event.target.value } }))
    // Once stock has moved, the cost follows purchases (Cost history).
    const stocked = !!start && Object.keys(start.onHand || {}).length > 0
    const goods = form.type === 'goods'
    const tracking = !!snap.control?.expiryTracking
    const units = snap.units || []
    const categories = snap.categories || []
    const wrong = !form.name.trim() ? 'Give the product a name.' : Number(form.salesPrice) < 0 || Number(form.costPrice) < 0 ? 'Prices cannot be below zero.' : !form.vatType ? 'Choose the VAT on the sales price.' : ''

    const pick = (event) => {
        const chosen = event.target.files?.[0]
        event.target.value = ''
        setFileProblem('')
        if (!chosen) return
        if (!IMAGE_TYPES.includes(chosen.type)) { setFileProblem('Choose a JPEG, PNG or WebP picture.'); return }
        if (chosen.size > IMAGE_MAX) { setFileProblem('The picture is over 2 MB. Choose a smaller one.'); return }
        setFile(chosen)
    }
    const send = () => {
        if (wrong || busy) return
        const out = { ...form }
        if (stocked) delete out.costPrice
        if (!goods) { delete out.restockLevels; delete out.productionSetup }
        if (start) { out.i_d = start.i_d; out.existing = true }
        onSave(out)
    }

    return (
        <SlideOver
            wide
            title={start ? `Edit ${nameOf(start.name, start.i_d)}` : 'New product'}
            onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button><span className='ux-push' />{wrong && form.name.trim() ? <span className='ux-note'>{wrong}</span> : null}<Button variant='primary' onClick={send} disabled={busy || !!wrong}>{busy ? 'Saving...' : start ? 'Save changes' : 'Add the product'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <h3 className='ux-section'>What it is</h3>
            <div className='inv-fields'>
                <Field label='Name' wide><input value={form.name} maxLength={120} onChange={set('name')} autoFocus={!start} /></Field>
                <Field label='Kind' hint={stocked ? 'It has stock movements, so this stays.' : 'Goods are counted in stock. Services are not.'}>
                    <select value={form.type} onChange={set('type')} disabled={stocked}><option value='goods'>Goods, stocked</option><option value='services'>Service</option></select>
                </Field>
                <Field label='Category'><select value={form.category} onChange={set('category')}><option value=''>No category</option>{categories.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
                <Field label='Sold in'><select value={form.salesUom} onChange={set('salesUom')}>{units.map((u) => <option key={u.code} value={u.code}>{u.name || u.code}</option>)}{units.some((u) => u.code === form.salesUom) ? null : <option value={form.salesUom}>{form.salesUom}</option>}</select></Field>
                <Field label='Bought in'><select value={form.purchaseUom} onChange={set('purchaseUom')}>{units.map((u) => <option key={u.code} value={u.code}>{u.name || u.code}</option>)}{units.some((u) => u.code === form.purchaseUom) ? null : <option value={form.purchaseUom}>{form.purchaseUom}</option>}</select></Field>
                <Field label='Barcode'><input value={form.barcode} maxLength={60} onChange={set('barcode')} /></Field>
            </div>

            <h3 className='ux-section inv-gap'>Prices</h3>
            <div className='inv-fields'>
                <Field label='Sales price'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.salesPrice)} onChange={set('salesPrice')} /></Field>
                {fit.part('product:vip') || Number(form.vipPrice) > 0 ? <Field label='VIP price' hint='Leave blank if there is none.'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.vipPrice)} onChange={set('vipPrice')} /></Field> : null}
                {fit.part('product:shortRest') || Number(form.shortRestPrice) > 0 ? <Field label='Short rest price' hint='For accommodation, if used.'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.shortRestPrice)} onChange={set('shortRestPrice')} /></Field> : null}
                <Field label='Cost price' hint={stocked ? 'Worked out from purchase receipts. Open the product and press its cost to see how.' : 'The cost of opening stock. Purchases replace it.'}>
                    {stocked ? <input value={money(start.costPrice)} disabled readOnly /> : <input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.costPrice)} onChange={set('costPrice')} />}
                </Field>
                <Field label='Mark-up %' hint='Used to suggest a sales price after a purchase.'><input type='number' min='0' step='any' value={twoDp(form.markUp)} onChange={set('markUp')} /></Field>
                <VatSelect label='VAT when sold' value={form.vatType} hint={form.vatType === 'exclusive' ? 'The till shows and charges the price with VAT added.' : !form.vatType ? 'Required. Most prices in Nigeria already include VAT.' : undefined} onChange={(vatType) => setForm((was) => ({ ...was, vatType }))} />
                <VatSelect label='VAT when bought' value={form.purchaseVatType} first='Same as when sold' onChange={(purchaseVatType) => setForm((was) => ({ ...was, purchaseVatType }))} />
                <VatRate settings={vat} type={form.vatType} value={form.vatCode} onChange={(vatCode) => setForm((was) => ({ ...was, vatCode }))} />
            </div>

            {goods ? (
                <>
                    <h3 className='ux-section inv-gap'>Stock</h3>
                    <div className='inv-fields'>
                        <Field label='Stock order' hint={POLICY_HELP[form.stockPolicy]}>
                            <select value={form.stockPolicy} onChange={set('stockPolicy')}>
                                <option value='average'>Weighted average</option>
                                <option value='fifo'>First in, first out</option>
                                <option value='fefo' disabled={!tracking && form.stockPolicy !== 'fefo'}>First expiring, first out{tracking ? '' : ' (turn on expiry tracking)'}</option>
                            </select>
                        </Field>
                        <Field label='Restock at' hint='Any place without its own level below. 10 if blank.'><input type='number' min='0' step='any' value={twoDp(form.restockLevel)} onChange={set('restockLevel')} /></Field>
                        <Field label='Order this many' hint='Suggested on a purchase request. Blank works it out.'><input type='number' min='0' step='any' value={twoDp(form.reorderQty)} onChange={set('reorderQty')} /></Field>
                        <Field label='Received into'><select value={form.buyTo} onChange={set('buyTo')}><option value=''>Choose on the purchase</option>{places.filter((p) => p.buys || p.name === form.buyTo).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                        <Field label='Preferred vendor' hint={onAddVendor ? <button type='button' className='ux-row-button' onClick={() => onAddVendor(form)}>Add a vendor</button> : undefined}>
                            <select value={form.preferredVendorId} onChange={set('preferredVendorId')}><option value=''>None</option>{vendors.map((v) => <option key={v._id} value={String(v._id)}>{nameOf(v.name, v.vendorNo)}</option>)}</select>
                        </Field>
                    </div>
                    {places.length ? (
                        <>
                            <p className='ux-label inv-gap-small'>Restock level at each place</p>
                            <TableRoom>
                                <table className='ux-table inv-levels'>
                                    <thead><tr><th>Place</th><th className='is-number'>On hand</th><th className='is-number'>Restock at</th></tr></thead>
                                    <tbody>{places.map((p) => (
                                        <tr key={p.name}>
                                            <td>{p.name}{p.sales ? <small className='inv-sub'>Sells</small> : p.buys ? <small className='inv-sub'>Receives purchases</small> : null}</td>
                                            <td className='is-number'>{start ? (start.onHand?.[p.name] ?? 0) : 0}</td>
                                            <td className='is-number'><input className='inv-num' type='number' min='0' step='any' aria-label={`Restock level at ${p.name}`} placeholder={form.restockLevel === '' ? '10' : form.restockLevel} value={form.restockLevels[p.name] ?? ''} onChange={setLevel(p.name)} /></td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            </TableRoom>
                        </>
                    ) : null}

                    <h3 className='ux-section inv-gap'>Production</h3>
                    <div className='inv-fields'>
                        <Field label='Usually' ><select value={form.productionSetup.defaultOrderType} onChange={setMaking('defaultOrderType')}><option value='production'>Produced</option><option value='assembly'>Assembled</option><option value='disassembly'>Taken apart</option></select></Field>
                        <Field label='Made at'><select value={form.productionSetup.defaultOutputWarehouse} onChange={setMaking('defaultOutputWarehouse')}><option value=''>Choose on the order</option>{places.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                        <Field label='Components from'><select value={form.productionSetup.sourceLocation} onChange={setMaking('sourceLocation')}><option value=''>Same place</option>{places.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                        <Field label='Batch size'><input type='number' min='0' step='any' value={twoDp(form.productionSetup.batchSize)} onChange={setMaking('batchSize')} /></Field>
                        <Field label='Production notes' wide><input value={form.productionNotes} maxLength={1000} onChange={set('productionNotes')} /></Field>
                    </div>
                </>
            ) : null}

            <h3 className='ux-section inv-gap'>Picture</h3>
            {start ? (
                <div className='inv-picture'>
                    <Picture src={preview || pictureOf(start)} alt={start.name} empty='No picture yet' note={file ? 'Not uploaded yet' : ''} />
                    <div className='inv-picture-actions'>
                        <label className='ux-btn'><input type='file' accept={IMAGE_TYPES.join(',')} onChange={pick} hidden />{start.imgId ? 'Choose another picture' : 'Choose a picture'}</label>
                        {file ? <Button variant='primary' disabled={busy} onClick={() => onImage(file, () => setFile(null))}>Upload it</Button> : null}
                        {file ? <Button onClick={() => setFile(null)}>Keep the old one</Button> : null}
                        {!file && start.imgId ? <Button variant='danger' disabled={busy} onClick={onRemoveImage}>Remove the picture</Button> : null}
                        <p className='ux-note'>JPEG, PNG or WebP, up to 2 MB.</p>
                        {fileProblem ? <p className='inv-error' role='alert'>{fileProblem}</p> : null}
                    </div>
                </div>
            ) : <p className='ux-note'>Add the product first, then open it to add a picture.</p>}
            {stocked ? <p className='ux-note inv-gap'>{nameOf(start.name, start.i_d)} has {totalOf(start.onHand)} on hand across every place.</p> : null}
        </SlideOver>
    )
}

export default ProductForm
