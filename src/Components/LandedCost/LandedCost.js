import { useEffect, useState } from 'react'
import { IoAdd, IoArrowBack, IoRefresh } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { dayOf, Facts, has, History, naira, nameAndId, newKey, Problem, qty, timeOf, useModulePage } from '../Shared/modulePage'

/**
 * Landed cost: freight, duty and clearing put on the goods they brought in,
 * and vendors' invoices checked against the order and the receipt. Every
 * figure and every permission is decided by the server
 * (wageserver LandedCost/landedCost.js).
 */
const BASIS = { value: 'By value', quantity: 'By quantity', weight: 'By weight', invoice: 'From the invoice' }
const INVOICE_WORDS = {
    checking: ['Being posted', 'warn'], held: ['Held for approval', 'warn'], matched: ['Matches', 'good'], approved: ['Approved', 'good'],
    declined: ['Declined', 'bad'], withdrawn: ['Withdrawn', ''], reversed: ['Reversed', ''],
}
const usedOf = (g) => Number(g.sales) + Number(g.making) + Number(g.loss) + Number(g.counts)

/** Where a cost ended up: still in stock, or already in what was sold or made. */
const WhereItWent = ({ goesTo }) => (
    <Facts rows={[
        ['Stays in the stock on hand', naira(goesTo.stock)],
        goesTo.sales ? ['Cost of goods already sold', naira(goesTo.sales)] : [],
        goesTo.making ? ['Goods already made from it', naira(goesTo.making)] : [],
        goesTo.loss ? ['Losses and write-offs', naira(goesTo.loss)] : [],
        goesTo.counts ? ['Stock counts and adjustments', naira(goesTo.counts)] : [],
        goesTo.used ? ['Carried through production into what was made', naira(goesTo.used)] : [],
        goesTo.records ? ['Earlier records corrected', qty(goesTo.records)] : [],
    ].filter((r) => r.length)} />
)

const CostForm = ({ data, page, onClose, onDone }) => {
    const [form, setForm] = useState({ from: data.bills.length ? 'bill' : 'new', billId: '', amount: '', vendorId: '', vendorInvoiceNo: '', description: 'Freight and clearing', postingDate: dayOf(), basis: 'value', purchases: [], weights: {}, notes: '' })
    const [key] = useState(newKey)
    const [words, setWords] = useState('')
    const [goods, setGoods] = useState([])
    const [preview, setPreview] = useState(null)
    const [problem, setProblem] = useState('')
    const [working, setWorking] = useState('')
    const set = (next) => { setPreview(null); setProblem(''); setForm((f) => ({ ...f, ...next })) }
    const byWeight = form.basis === 'weight'
    const chosen = form.purchases.join(',')

    useEffect(() => {
        if (!byWeight || !chosen) { setGoods([]); return undefined }
        let left = false
        page.ask('costs/goods', { purchases: chosen.split(',').map(Number) }).then((resp) => {
            if (left) return
            if (!resp.ok) { setProblem(resp.mess); return }
            const each = [...new Map(resp.goods.map((g) => [g.productId, g])).values()]
            setGoods(each)
            setForm((f) => ({ ...f, weights: { ...Object.fromEntries(each.map((g) => [g.productId, g.weight])), ...f.weights } }))
        })
        return () => { left = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [byWeight, chosen])

    const body = { purchases: form.purchases, basis: form.basis, amount: form.amount, weights: form.weights }
    const work = async () => {
        setWorking('preview')
        const resp = await page.ask('costs/preview', body)
        setWorking('')
        if (!resp.ok) { setProblem(resp.mess); return }
        setPreview(resp)
    }
    const post = async () => {
        setWorking('post')
        const resp = await page.send('costs/post', {
            ...body, key, notes: form.notes, postingDate: form.postingDate,
            ...(form.from === 'new' ? { newBill: { vendorId: form.vendorId, vendorInvoiceNo: form.vendorInvoiceNo, amount: form.amount, description: form.description } } : { billId: form.billId }),
        }, { quiet: true })
        setWorking('')
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    const receipts = data.purchases.filter((p) => form.purchases.includes(p.ref) || has(p, words, ['documentNo', 'vendor', 'day', 'location']))

    return (
        <SlideOver
            title='Add landed cost' subtitle='Puts freight, duty, clearing or handling on the goods it brought in.' wide onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button>{preview
                ? <Button variant='primary' disabled={!!working} onClick={post}>{working === 'post' ? 'Posting...' : 'Post landed cost'}</Button>
                : <Button variant='primary' disabled={!!working || !form.purchases.length || !form.amount || (form.from === 'bill' ? !form.billId : !form.vendorId)} onClick={work}>{working ? 'Working it out...' : 'Work it out'}</Button>}</>}
        >
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <fieldset className='mp-box'>
                    <legend>The cost</legend>
                    <Field label='Where the cost comes from'>
                        <select value={form.from} onChange={(e) => set({ from: e.target.value, billId: '', amount: '' })}>
                            <option value='bill'>A vendor bill already recorded</option>
                            <option value='new'>A new bill, recorded now</option>
                        </select>
                    </Field>
                    {form.from === 'bill' ? (
                        <Field label='Bill' hint='Bills with an amount not yet put on goods.'>
                            <select value={form.billId} onChange={(e) => { const bill = data.bills.find((b) => b._id === e.target.value); set({ billId: e.target.value, amount: bill ? String(bill.left) : '' }) }}>
                                <option value=''>Choose a bill</option>
                                {data.bills.map((b) => <option key={b._id} value={b._id}>{`${b.billNo}, ${b.vendorName}${b.what ? `, ${b.what}` : ''}, ${naira(b.left)} left`}</option>)}
                            </select>
                        </Field>
                    ) : (
                        <div className='ux-grid'>
                            <Field label='Vendor'>
                                <select value={form.vendorId} onChange={(e) => set({ vendorId: e.target.value })}>
                                    <option value=''>Choose who sent the bill</option>
                                    {data.vendors.map((v) => <option key={v._id} value={v._id}>{nameAndId(v.name, v.vendorNo)}</option>)}
                                </select>
                            </Field>
                            <Field label='Number on their invoice'><input value={form.vendorInvoiceNo} maxLength={60} onChange={(e) => set({ vendorInvoiceNo: e.target.value })} /></Field>
                            <Field label='What it is for'><input value={form.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} /></Field>
                        </div>
                    )}
                    <div className='ux-grid'>
                        <Field label='Amount to put on the goods'><input type='number' inputMode='decimal' min='0' step='any' value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
                        <Field label='Posting date'><input type='date' value={form.postingDate} onChange={(e) => set({ postingDate: e.target.value })} /></Field>
                    </div>
                </fieldset>
                <fieldset className='mp-box'>
                    <legend>The goods</legend>
                    <SearchBox label='Search received purchases' value={words} onChange={(e) => setWords(e.target.value)} />
                    <div className='mp-choose'>
                        {receipts.slice(0, 200).map((p) => <Check key={p.ref} label={`${p.documentNo}, ${p.vendor || 'no vendor'}`} note={`${p.day}, ${naira(p.amount)}${p.location ? `, ${p.location}` : ''}`} checked={form.purchases.includes(p.ref)} onChange={(e) => set({ purchases: e.target.checked ? [...form.purchases, p.ref] : form.purchases.filter((r) => r !== p.ref) })} />)}
                        {!receipts.length ? <p className='ux-note'>No received purchase matches.</p> : null}
                        {receipts.length > 200 ? <p className='ux-note'>The newest 200 are shown. Search for an older one.</p> : null}
                    </div>
                    <Field label='Spread it' hint={byWeight ? 'Enter what one unit of each product weighs.' : ''}>
                        <select value={form.basis} onChange={(e) => set({ basis: e.target.value })}>
                            {['value', 'quantity', 'weight'].map((b) => <option key={b} value={b}>{BASIS[b]}</option>)}
                        </select>
                    </Field>
                    {byWeight && goods.length ? <div className='ux-grid'>{goods.map((g) => <Field key={g.productId} label={`Weight of one ${g.uom || 'unit'} of ${nameAndId(g.name, g.productId)}`}><input type='number' inputMode='decimal' min='0' step='any' value={form.weights[g.productId] ?? ''} onChange={(e) => set({ weights: { ...form.weights, [g.productId]: e.target.value } })} /></Field>)}</div> : null}
                </fieldset>
                <Field label='Notes' hint='Optional.'><input value={form.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} /></Field>
                {preview ? (
                    <section className='mp-section'>
                        <h3 className='ux-section'>What it does</h3>
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Purchase</th><th className='is-num'>Quantity</th><th className='is-num'>Cost before</th><th className='is-num'>Added</th></tr></thead>
                                <tbody>{preview.lines.map((l) => <tr key={l.key}><td>{nameAndId(l.name, l.productId)}</td><td>{l.purchaseNo}</td><td className='is-num'>{`${qty(l.quantity)} ${l.uom || ''}`}</td><td className='is-num'>{naira(l.value)}</td><td className='is-num'>{naira(l.share)}</td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                        <WhereItWent goesTo={preview.goesTo} />
                        <p className='ux-note'>Records since these goods came in get a correcting entry for their exact share, dated on their own day. The records themselves are not changed.</p>
                    </section>
                ) : null}
            </div>
        </SlideOver>
    )
}

const InvoiceForm = ({ data, page, first, onClose, onDone }) => {
    const [ref, setRef] = useState(first || '')
    const [start, setStart] = useState(null)
    const [form, setForm] = useState({ vendorInvoiceNo: '', invoiceDate: dayOf(), otherCharges: '', reason: '' })
    const [lines, setLines] = useState([])
    const [result, setResult] = useState(null)
    const [problem, setProblem] = useState('')
    const [working, setWorking] = useState('')
    const open = data.purchases.filter((p) => !p.invoice && !p.separate)
    useEffect(() => {
        setStart(null); setResult(null); setProblem('')
        if (!ref) return undefined
        let left = false
        page.ask('invoices/start', { purchase: Number(ref) }).then((resp) => {
            if (left) return
            if (!resp.ok) { setProblem(resp.mess); return }
            setStart(resp)
            setLines(resp.lines.map((l) => ({ ...l, quantity: String(l.received), unitPrice: String(l.orderedPrice ?? l.receivedPrice) })))
        })
        return () => { left = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ref])
    const change = (i, next) => { setResult(null); setLines((all) => all.map((l, at) => (at === i ? { ...l, ...next } : l))) }
    const body = { purchase: Number(ref), ...form, lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity || 0, unitPrice: l.unitPrice || 0 })) }
    const check = async () => {
        setWorking('check')
        const resp = await page.ask('invoices/check', body)
        setWorking('')
        if (!resp.ok) { setProblem(resp.mess); return }
        setProblem(''); setResult(resp.result)
    }
    const record = async () => {
        setWorking('record')
        const resp = await page.send('invoices/record', body, { quiet: true })
        setWorking('')
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    return (
        <SlideOver
            title='Record a vendor invoice' subtitle='Checked line by line against what was ordered and what was received.' wide onClose={onClose}
            footer={<><Button onClick={onClose}>Cancel</Button>{result
                ? <Button variant='primary' disabled={!!working || (!result.matched && !form.reason.trim())} onClick={record}>{working ? 'Recording...' : result.matched ? 'Record the invoice' : 'Send for approval'}</Button>
                : <Button variant='primary' disabled={!!working || !start || !form.vendorInvoiceNo.trim()} onClick={check}>{working ? 'Checking...' : 'Check the invoice'}</Button>}</>}
        >
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <Field label='Purchase' hint='Received purchases with no vendor invoice yet.'>
                    <select value={ref} onChange={(e) => setRef(e.target.value)}>
                        <option value=''>Choose the purchase</option>
                        {open.map((p) => <option key={p.ref} value={p.ref}>{`${p.documentNo}, ${p.vendor || 'no vendor'}, ${p.day}, ${naira(p.amount)}`}</option>)}
                    </select>
                </Field>
                {ref && !start && !problem ? <Loading label='Loading what was received' rows={2} /> : null}
                {start ? (
                    <>
                        <div className='ux-grid'>
                            <Field label='Number on the invoice'><input value={form.vendorInvoiceNo} maxLength={60} onChange={(e) => setForm({ ...form, vendorInvoiceNo: e.target.value })} /></Field>
                            <Field label='Date on the invoice'><input type='date' max={dayOf()} value={form.invoiceDate} onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })} /></Field>
                            <Field label='Other charges on it' hint='Such as delivery. Spread over the goods by value.'><input type='number' inputMode='decimal' min='0' step='any' value={form.otherCharges} onChange={(e) => { setResult(null); setForm({ ...form, otherCharges: e.target.value }) }} /></Field>
                        </div>
                        {!start.orderKept ? <p className='ux-note'>The order lines of this purchase were not kept, so the invoice is checked against the receipt alone.</p> : null}
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th className='is-num'>Ordered</th><th className='is-num'>Order price</th><th className='is-num'>Received</th><th>Invoiced</th><th>Invoice price</th><th className='is-num'>Total</th></tr></thead>
                                <tbody>{lines.map((l, i) => (
                                    <tr key={l.productId}>
                                        <td>{nameAndId(l.name, l.productId)}</td>
                                        <td className='is-num'>{l.ordered === null ? 'Not ordered' : qty(l.ordered)}</td>
                                        <td className='is-num'>{l.orderedPrice === null ? '-' : naira(l.orderedPrice)}</td>
                                        <td className='is-num'>{`${qty(l.received)} ${l.uom || ''}`}</td>
                                        <td><input className='ux-input mp-cell' aria-label={`Invoiced quantity of ${l.name}`} type='number' inputMode='decimal' min='0' step='any' value={l.quantity} onChange={(e) => change(i, { quantity: e.target.value })} /></td>
                                        <td><input className='ux-input mp-cell' aria-label={`Invoice price of ${l.name}`} type='number' inputMode='decimal' min='0' step='any' value={l.unitPrice} onChange={(e) => change(i, { unitPrice: e.target.value })} /></td>
                                        <td className='is-num'>{naira(Number(l.quantity || 0) * Number(l.unitPrice || 0))}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    </>
                ) : null}
                {result ? (
                    <>
                        <Notice tone={result.matched ? 'good' : 'warn'} title={result.matched ? 'It matches the order and the receipt' : 'It does not match'}>
                            {`The invoice is ${naira(result.total)}, the goods received were ${naira(result.goodsReceived)}.${result.matched ? '' : ' It will be held for approval, and nothing can be paid on this purchase until then.'}`}
                        </Notice>
                        {result.matched ? null : (
                            <>
                                <Differences invoice={result} />
                                <Field label='What explains the difference' hint='Whoever approves it reads this.'><textarea rows={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
                            </>
                        )}
                    </>
                ) : null}
            </div>
        </SlideOver>
    )
}

const Differences = ({ invoice }) => (
    <TableRoom>
        <table className='ux-table'>
            <thead><tr><th>Product</th><th className='is-num'>Ordered</th><th className='is-num'>Received</th><th className='is-num'>Invoiced</th><th className='is-num'>Difference</th><th>What is wrong</th></tr></thead>
            <tbody>
                {invoice.lines.map((l) => (
                    <tr key={l.productId}>
                        <td>{nameAndId(l.name, l.productId)}</td>
                        <td className='is-num'>{l.ordered ? <>{qty(l.ordered.quantity)}<small className='mp-sub'>{`at ${naira(l.ordered.unitPrice)}`}</small></> : '-'}</td>
                        <td className='is-num'>{qty(l.received.quantity)}<small className='mp-sub'>{`at ${naira(l.received.unitPrice)}`}</small></td>
                        <td className='is-num'>{qty(l.billed.quantity)}<small className='mp-sub'>{`at ${naira(l.billed.unitPrice)}`}</small></td>
                        <td className='is-num'>{naira(l.difference)}</td>
                        <td>{l.problems.length ? l.problems.map((p) => <span key={p} className='mp-sub'>{p}</span>) : 'Matches'}</td>
                    </tr>
                ))}
                {(invoice.problems || []).map((p) => <tr key={p}><td colSpan={6}>{p}</td></tr>)}
            </tbody>
        </table>
    </TableRoom>
)

const LandedCost = () => {
    const page = useModulePage('landedCost', 'Landed cost')
    const { data, failed, busy, load, send, who, link } = page
    const { asked: askedCost, from, back } = useAskedFor('cost')
    const { asked: askedInvoice } = useAskedFor('invoice')
    const [tab, setTab] = useKept('tab', 'costs')
    const [words, setWords] = useKept('words', '')
    const [open, setOpen] = useKept('open', '')
    const [adding, setAdding] = useState('')
    const [question, setQuestion] = useState(null)
    const [problem, setProblem] = useState('')
    const [settings, setSettings] = useState(null)

    useEffect(() => { if (data?.settings) setSettings(data.settings) }, [data?.settings])
    useEffect(() => {
        if (!data) return
        // Links carry the number; the General Ledger only knows the record's id.
        if (askedCost) { setTab('costs'); setOpen(`cost:${data.costs.find((c) => c._id === askedCost)?.costNo || askedCost}`) }
        if (askedInvoice) { setTab('invoices'); setOpen(`invoice:${askedInvoice}`) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedCost, askedInvoice, !!data])

    const may = data?.may || {}
    const shown = data?.approverOnly ? 'invoices' : tab
    const cost = data?.costs?.find((c) => open === `cost:${c.costNo}`)
    const invoice = data?.invoices?.find((i) => open === `invoice:${i.matchNo}`)
    const purchase = (p) => link('purchase', { purchase: p.documentNo || String(p.ref) }, p.documentNo || String(p.ref))
    const answer = async () => {
        const resp = await send(question.path, { id: question.id, ...(question.field ? { [question.field]: question.text } : {}), ...(question.more || {}) }, { quiet: true })
        if (!resp.ok) { setProblem(resp.mess); return }
        setQuestion(null)
    }
    const askWhy = (q) => { setProblem(''); setQuestion({ text: '', ...q }) }

    const costs = (data?.costs || []).filter((c) => has({ ...c, p: c.purchases.map((x) => x.documentNo).join(' ') }, words, ['costNo', 'billNo', 'vendorName', 'p', 'matchNo']))
    const invoices = (data?.invoices || []).filter((i) => has(i, words, ['matchNo', 'vendorInvoiceNo', 'purchaseNo', 'vendorName']))
    const waiting = (data?.invoices || []).filter((i) => i.mayDecide).length
    const correcting = (data?.costs || []).filter((c) => c.correctionError)

    return (
        <main className='ux mp'>
            <SectionHead
                title='Landed cost'
                description='Freight, duty and clearing put on the goods they brought in, and vendors’ invoices checked against the order and the receipt.'
                actions={<>
                    {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {may.invoice ? <Button onClick={() => setAdding('invoice')}><IoAdd /> Record a vendor invoice</Button> : null}
                    {may.post ? <Button variant='primary' onClick={() => setAdding('cost')}><IoAdd /> Add landed cost</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading landed cost' rows={5} /></Card> : null}
            {data && !data.approverOnly ? <Tabs label='What to show' value={tab} onChange={setTab} items={[{ key: 'costs', label: 'Landed costs' }, { key: 'invoices', label: waiting ? `Vendor invoices (${waiting} for you)` : 'Vendor invoices' }, ...(may.setup ? [{ key: 'settings', label: 'Settings' }] : [])]} /> : null}
            {correcting.map((c) => <Notice key={c._id} tone='bad' title={`Earlier records are not corrected yet for ${c.costNo}`} action={link('inventory', { tab: 'corrections' }, 'Open Cost corrections')}>{c.correctionError}</Notice>)}

            {data && shown !== 'settings' ? <div className='ux-toolbar'><SearchBox label={shown === 'costs' ? 'Search by number, bill, vendor or purchase' : 'Search by number, purchase or vendor'} value={words} onChange={(e) => setWords(e.target.value)} /></div> : null}

            {data && shown === 'costs' ? (
                <Card flush title='Landed costs' description='Open one to see each product’s share and where the cost went.'>
                    {costs.length ? (
                        <Paged rows={costs} label='landed costs' keepAs='costs' resetKey={words}>{(rows) => (
                            <table className='ux-table'>
                                <thead><tr><th>Number</th><th>Date</th><th>Bill</th><th>Vendor</th><th>Purchases</th><th className='is-num'>Amount</th><th className='is-num'>In stock</th><th className='is-num'>Already sold or used</th><th>State</th></tr></thead>
                                <tbody>{rows.map((c) => (
                                    <tr key={c._id} className={[c.costNo, c._id].includes(askedCost) ? 'mp-asked' : ''}>
                                        <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpen(`cost:${c.costNo}`)}>{c.costNo}</button></td>
                                        <td>{c.postingDate}</td>
                                        <td>{c.billNo ? link('business-partners', { openGlSource: `VendorBills:${c.billId}` }, c.billNo) : <button type='button' className='ux-row-button mp-inline' onClick={() => { setTab('invoices'); setOpen(`invoice:${c.matchNo}`) }}>{c.matchNo}</button>}</td>
                                        <td>{nameAndId(c.vendorName, c.vendorNo)}</td>
                                        <td>{c.purchases.map((p) => <span key={p.ref} className='mp-sub'>{purchase(p)}</span>)}</td>
                                        <td className='is-num'>{naira(c.amount)}</td>
                                        <td className='is-num'>{c.status === 'posted' ? naira(c.goesTo.stock) : '-'}</td>
                                        <td className='is-num'>{c.status === 'posted' ? naira(usedOf(c.goesTo)) : '-'}</td>
                                        <td>{c.status === 'reversed' ? <Tag>Reversed</Tag> : c.correctionError ? <Tag tone='bad'>Correction stopped</Tag> : c.correcting ? <Tag tone='warn'>Correcting records</Tag> : c.ledger === 'posted' ? <Tag tone='good'>Posted</Tag> : <Tag tone='warn'>Not in the ledger yet</Tag>}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title={words ? 'Nothing matches' : 'No landed cost yet'}>{words ? 'Try another word.' : 'Add the freight or duty of a purchase to see what the goods really cost.'}</Empty>}
                </Card>
            ) : null}

            {data && shown === 'invoices' ? (
                <Card flush title='Vendor invoices' description='An invoice outside the tolerance is held, and its purchase cannot be paid until an approver decides.'>
                    {invoices.length ? (
                        <Paged rows={invoices} label='vendor invoices' keepAs='invoices' resetKey={words}>{(rows) => (
                            <table className='ux-table'>
                                <thead><tr><th>Number</th><th>Vendor’s number</th><th>Invoice date</th><th>Recorded</th><th>Purchase</th><th>Vendor</th><th className='is-num'>Received</th><th className='is-num'>Invoiced</th><th className='is-num'>Difference</th><th>State</th></tr></thead>
                                <tbody>{rows.map((i) => (
                                    <tr key={i._id} className={askedInvoice === i.matchNo ? 'mp-asked' : ''}>
                                        <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpen(`invoice:${i.matchNo}`)}>{i.matchNo}</button></td>
                                        <td>{i.vendorInvoiceNo}</td><td>{i.invoiceDate}</td><td>{timeOf(i.createdAt)}</td>
                                        <td>{purchase({ ref: i.purchaseRef, documentNo: i.purchaseNo })}</td>
                                        <td>{nameAndId(i.vendorName, i.vendorNo)}</td>
                                        <td className='is-num'>{naira(i.goodsReceived)}</td><td className='is-num'>{naira(i.total)}</td><td className='is-num'>{naira(i.difference)}</td>
                                        <td><Tag tone={INVOICE_WORDS[i.status]?.[1]}>{i.mayDecide ? 'Waits for you' : INVOICE_WORDS[i.status]?.[0] || i.status}</Tag></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title={words ? 'Nothing matches' : 'No vendor invoice yet'}>{data.approverOnly ? 'Invoices that do not match and wait for your approval show here.' : 'Record the vendor’s invoice when it comes, to check it before paying.'}</Empty>}
                </Card>
            ) : null}

            {data && shown === 'settings' && settings ? (
                <Card title='What an invoice may differ by' description='Applies to invoices recorded from now on.' footer={<Button variant='primary' disabled={!!busy} onClick={() => send('settings/save', settings)}>{busy === 'settings/save' ? 'Saving...' : 'Save settings'}</Button>}>
                    <div className='mp-form'>
                        <div className='ux-grid'>
                            <Field label='Quantity, percent' hint='0 means the quantity must be exact.'><input type='number' min='0' max='100' step='any' value={settings.quantityPct} onChange={(e) => setSettings({ ...settings, quantityPct: e.target.value })} /></Field>
                            <Field label='Price, percent' hint='0 means the price must be exact.'><input type='number' min='0' max='100' step='any' value={settings.pricePct} onChange={(e) => setSettings({ ...settings, pricePct: e.target.value })} /></Field>
                            <Field label='Most the whole invoice may differ by' hint='In naira. 0 sets no limit beyond the percentages.'><input type='number' min='0' step='any' value={settings.amount} onChange={(e) => setSettings({ ...settings, amount: e.target.value })} /></Field>
                        </div>
                        <Check label='Pay a purchase only once its vendor invoice is recorded' note='Without this, purchases with no invoice can still be paid as they are today.' checked={!!settings.invoiceBeforePayment} onChange={(e) => setSettings({ ...settings, invoiceBeforePayment: e.target.checked })} />
                    </div>
                </Card>
            ) : null}

            {adding === 'cost' ? <CostForm data={data} page={page} onClose={() => setAdding('')} onDone={(resp) => { setAdding(''); setTab('costs'); setOpen(`cost:${resp.costNo}`) }} /> : null}
            {adding.startsWith('invoice') ? <InvoiceForm data={data} page={page} onClose={() => setAdding('')} onDone={(resp) => { setAdding(''); setTab('invoices'); setOpen(`invoice:${resp.matchNo}`) }} /> : null}

            {cost ? (
                <SlideOver
                    title={cost.costNo} subtitle={cost.words} wide onClose={() => setOpen('')}
                    footer={cost.status === 'posted' && ((may.post && cost.kind === 'landed') || cost.ledger !== 'posted') ? <>
                        {cost.ledger !== 'posted' && (may.post || may.invoice) ? <Button disabled={!!busy} onClick={() => send('costs/repost', { id: cost._id })}>Post to the ledger again</Button> : null}
                        {may.post && cost.kind === 'landed' ? <Button variant='danger' disabled={!!busy} onClick={() => askWhy({ title: `Reverse ${cost.costNo}?`, path: 'costs/reverse', id: cost._id, field: 'reason', label: 'Why', button: 'Reverse it', words: `${naira(cost.amount)} comes off the goods and goes back on ${cost.billNo}. Records it corrected are corrected back.` })}>Reverse</Button> : null}
                    </> : null}
                >
                    <Facts rows={[
                        ['Amount', naira(cost.amount)], ['Posting date', cost.postingDate], ['Recorded', `${timeOf(cost.createdAt)}, ${who(cost.createdBy)}`], ['Vendor', nameAndId(cost.vendorName, cost.vendorNo)],
                        ['Spread', BASIS[cost.basis]], ['Vendor’s number', cost.vendorInvoiceNo], ['Notes', cost.notes], cost.reversedAt ? ['Reversed', `${timeOf(cost.reversedAt)}, ${who(cost.reversedBy)}. ${cost.reversedReason || ''}`] : ['', ''],
                    ].filter(([l]) => l)} />
                    <section className='mp-section'>
                        <h3 className='ux-section'>Each product’s share</h3>
                        <TableRoom><table className='ux-table'>
                            <thead><tr><th>Product</th><th>Place</th><th>Purchase</th><th className='is-num'>Quantity</th><th className='is-num'>Cost before</th><th className='is-num'>Share</th></tr></thead>
                            <tbody>{cost.lines.map((l) => <tr key={l.key}><td>{link('inventory', { product: l.productId }, nameAndId(l.name, l.productId))}</td><td>{l.location}</td><td>{l.purchaseNo}</td><td className='is-num'>{`${qty(l.quantity)} ${l.uom || ''}`}</td><td className='is-num'>{naira(l.value)}</td><td className='is-num'>{naira(l.share)}</td></tr>)}</tbody>
                        </table></TableRoom>
                    </section>
                    {cost.status === 'posted' ? <section className='mp-section'><h3 className='ux-section'>Where it went</h3><WhereItWent goesTo={cost.goesTo} />{cost.runNo ? <p>{link('inventory', { tab: 'corrections', run: cost.runNo }, `See the corrected records in ${cost.runNo}`)}</p> : null}</section> : null}
                    <History steps={cost.history} who={who} />
                </SlideOver>
            ) : null}

            {invoice ? (
                <SlideOver
                    title={invoice.matchNo} subtitle={`Invoice ${invoice.vendorInvoiceNo} from ${nameAndId(invoice.vendorName, invoice.vendorNo)}`} wide onClose={() => setOpen('')}
                    footer={<>
                        {invoice.status === 'held' && (invoice.mine || may.setup) ? <Button className='ux-push' disabled={!!busy} onClick={() => askWhy({ title: `Withdraw ${invoice.matchNo}?`, path: 'invoices/withdraw', id: invoice._id, button: 'Withdraw it', words: 'It stays on record, and a new invoice can be recorded on the purchase.' })}>Withdraw</Button> : null}
                        {invoice.mayDecide ? <><Button variant='danger' disabled={!!busy} onClick={() => askWhy({ title: `Decline ${invoice.matchNo}?`, path: 'invoices/decide', id: invoice._id, field: 'note', label: 'Why it is declined', more: { approve: false }, button: 'Decline it', words: 'The purchase still owes what was received.' })}>Decline</Button>
                            <Button variant='primary' disabled={!!busy} onClick={() => askWhy({ title: `Approve ${invoice.matchNo}?`, path: 'invoices/decide', id: invoice._id, field: 'note', label: 'Note', optional: true, more: { approve: true }, button: 'Approve it', words: `${invoice.purchaseNo} will owe ${naira(invoice.total)}, and the difference of ${naira(invoice.difference)} goes into the cost of the goods.` })}>Approve</Button></> : null}
                        {may.invoice && !invoice.steps && ['matched', 'approved'].includes(invoice.status) ? <Button variant='danger' disabled={!!busy} onClick={() => askWhy({ title: `Reverse ${invoice.matchNo}?`, path: 'invoices/reverse', id: invoice._id, field: 'reason', label: 'Why', button: 'Reverse it', words: `${invoice.purchaseNo} owes ${naira(invoice.purchaseAmountBefore)} again.` })}>Reverse</Button> : null}
                    </>}
                >
                    <Facts rows={[
                        ['State', INVOICE_WORDS[invoice.status]?.[0]], ['Purchase', purchase({ ref: invoice.purchaseRef, documentNo: invoice.purchaseNo })], ['Invoice date', invoice.invoiceDate], ['Recorded', `${timeOf(invoice.createdAt)}, ${who(invoice.requestedBy)}`],
                        ['Goods received', naira(invoice.goodsReceived)], ['Other charges', invoice.otherCharges ? naira(invoice.otherCharges) : ''], ['Invoice total', naira(invoice.total)], ['Difference', naira(invoice.difference)],
                        ['Explanation', invoice.reason], ['Why it was declined', invoice.decisionNote], ['Cost posted as', invoice.costNo ? <button type='button' className='ux-row-button mp-inline' onClick={() => { setTab('costs'); setOpen(`cost:${invoice.costNo}`) }}>{invoice.costNo}</button> : ''],
                    ]} />
                    <section className='mp-section'><h3 className='ux-section'>Order, receipt and invoice</h3><Differences invoice={invoice} />
                        <p className='ux-note'>{`Allowed when it was recorded: ${invoice.tolerance.quantityPct}% on quantity, ${invoice.tolerance.pricePct}% on price${invoice.tolerance.amount ? `, ${naira(invoice.tolerance.amount)} on the whole` : ''}.`}</p></section>
                    {invoice.approvals?.length ? <section className='mp-section'><h3 className='ux-section'>Approvals</h3><ul className='mp-history'>{invoice.approvals.map((a, i) => <li key={i}>{`${timeOf(a.at || a.approvedAt)}, ${who(a.by || a.handlerId || a.approver)}, rank ${a.level}${a.note ? `: ${a.note}` : ''}`}</li>)}</ul></section> : null}
                    <History steps={invoice.history} who={who} />
                </SlideOver>
            ) : null}

            {question ? (
                <Dialog title={question.title} onClose={() => setQuestion(null)} onSubmit={answer} footer={<><Button onClick={() => setQuestion(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={!!busy || (question.field && !question.optional && !question.text.trim())}>{busy ? 'Saving...' : question.button}</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>{question.words}</p>
                    {question.field ? <Field label={question.label} hint={question.optional ? 'Optional.' : ''}><textarea rows={3} maxLength={300} value={question.text} onChange={(e) => setQuestion({ ...question, text: e.target.value })} /></Field> : null}
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(LandedCost)
