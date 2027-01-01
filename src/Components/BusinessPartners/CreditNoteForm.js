import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Field, LoadFailed, Loading, Notice, SlideOver, TableRoom } from '../Shared/ui/kit'
import { money, round2, today } from './partnerFields'
import { twoDp } from '../../Resources/twoDp'

/** Whoever holds Post credit notes, under Customers and Vendors in Team Access. */
export const mayCredit = (companyRecord) => companyRecord?.status === 'admin' || ['all', 'post_credit_notes'].some((name) => (companyRecord?.permissions || []).includes(name))

/**
 * Takes money off an invoice already posted, line by line, and can put the
 * goods back into stock. The invoice stays as it was; its income and VAT come
 * back on the credit note (wageserver BusinessPartners/creditNotes.js). The
 * server knows what was credited and shipped before, so the limits come from
 * it and are checked again when it is posted.
 */
const CreditNoteForm = ({ invoiceNo, minDate = '', onDone, onClose }) => {
    const { fetchServer, server } = useContext(ContextProvider)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [lines, setLines] = useState([])
    const [reason, setReason] = useState('')
    const [postingDate, setPostingDate] = useState(today())
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    // The same press sent twice posts one credit note.
    const key = useRef(`cn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
    const ask = (path, body) => Promise.resolve(fetchServer('POST', body, `business-partners/creditNote/${path}`, server)).catch(() => null)
    const load = async () => {
        setFailed('')
        const resp = await ask('start', { invoiceNo })
        if (!resp?.ok) { setFailed(resp?.mess || 'The invoice could not be loaded. Check the connection and try again.'); return }
        setData(resp)
        setLines(resp.lines.map((line) => ({ at: line.at, quantity: '', back: '', amount: '' })))
    }
    useEffect(() => { load() }, [invoiceNo]) // eslint-disable-line react-hooks/exhaustive-deps

    const set = (at, changes) => setLines((was) => was.map((line, index) => (index === at ? { ...line, ...changes } : line)))
    // Typing a quantity fills its share of the line; the amount can still be changed.
    const setQuantity = (at, value) => {
        const line = data.lines[at]
        const quantity = Number(value) || 0
        const amount = line.quantity ? Math.min(line.left, round2((line.lineTotal * quantity) / line.quantity)) : 0
        set(at, { quantity: value, amount: quantity ? String(amount) : '', ...(Number(lines[at].back) > quantity ? { back: String(quantity) } : {}) })
    }
    const total = round2(lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0))
    const wrong = (line) => {
        const own = data.lines[line.at]
        if (Number(line.amount) > own.left + 0.005) return `Only ${money(own.left)} is left to credit.`
        if (Number(line.quantity) > own.quantityLeft + 1e-6) return `At most ${own.quantityLeft} can be credited.`
        if (Number(line.back) > (Number(line.quantity) || 0) + 1e-6) return 'No more can go back to stock than is credited.'
        if (Number(line.back) > own.canReturn + 1e-6) return `Only ${own.canReturn} was shipped and not returned yet.`
        return ''
    }
    const bad = lines.some(wrong)
    const badDate = postingDate > today() || (minDate && postingDate < minDate) || (data && postingDate < String(data.invoice.postingDate).slice(0, 10))
    const missing = !total ? 'Enter how much to take off at least one line.' : !reason.trim() ? 'Say why it is credited.' : badDate ? 'Choose another date.' : ''
    const send = async () => {
        if (busy || bad || missing) return
        setBusy(true)
        setProblem('')
        const resp = await ask('post', {
            key: key.current, invoiceNo, postingDate, reason: reason.trim(),
            lines: lines.filter((line) => Number(line.amount) > 0).map((line) => ({ at: line.at, quantity: Number(line.quantity) || 0, back: Number(line.back) || 0, amount: round2(line.amount) })),
        })
        setBusy(false)
        if (!resp?.ok) { setProblem(resp?.mess || 'The credit note was not posted. Check the connection and try again.'); return }
        onDone(resp)
    }
    const stocked = (data?.lines || []).some((line) => line.canReturn > 0)

    return (
        <SlideOver
            wide
            className='bpx-form'
            title={`Credit note for ${invoiceNo}`}
            subtitle='Posted as soon as it is saved. The invoice stays as it is, and owes less.'
            onClose={() => { if (!busy) onClose() }}
            footer={<><span className='bpx-total'>Credit <strong>{money(total)}</strong></span><Button className='ux-push' disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy || !data || bad || !!missing} onClick={send}>{busy ? 'Posting...' : 'Post credit note'}</Button></>}
        >
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !data ? <Loading label='Loading the invoice' rows={4} /> : (
                <>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'><span role='alert'>{problem}</span></Notice></div> : null}
                    <p className='ux-note'>{data.invoice.customerName}, {money(data.invoice.total)}. {data.credited ? `${money(data.credited)} was credited before, so ${money(data.left)} is left.` : 'Nothing has been credited on it yet.'}</p>
                    <div className='ux-card bpx-rows'>
                        <TableRoom>
                            <table className='ux-table bpx-grid'>
                                <thead><tr><th>Line</th><th className='is-number'>Invoiced</th><th>Quantity credited</th>{stocked ? <th>Back into stock</th> : null}<th>Amount, VAT included</th></tr></thead>
                                <tbody>{data.lines.map((line, index) => (
                                    <tr key={line.at} className={wrong(lines[index]) ? 'is-warn' : undefined}>
                                        <td>{line.description}{line.location ? <span className='ux-note bpx-sub'>{line.location}</span> : null}{wrong(lines[index]) ? <p className='bpx-error' role='alert'>{wrong(lines[index])}</p> : null}</td>
                                        <td className='is-number'>{twoDp(line.quantity)}<span className='ux-note bpx-sub'>{money(line.lineTotal)}</span></td>
                                        <td><input className='ux-input bpx-num' type='number' min='0' max={line.quantityLeft} step='any' inputMode='decimal' aria-label={`Quantity credited, ${line.description}`} disabled={busy || !line.quantityLeft} value={lines[index].quantity} onChange={(event) => setQuantity(index, event.target.value)} /></td>
                                        {stocked ? <td>{line.canReturn ? <input className='ux-input bpx-num' type='number' min='0' max={line.canReturn} step='any' inputMode='decimal' aria-label={`Back into stock, ${line.description}`} disabled={busy} value={lines[index].back} onChange={(event) => set(index, { back: event.target.value })} /> : <span className='ux-muted'>Nothing shipped</span>}</td> : null}
                                        <td><input className='ux-input bpx-num' type='number' min='0' max={line.left} step='any' inputMode='decimal' aria-label={`Amount credited, ${line.description}`} disabled={busy || !line.left} value={lines[index].amount} onChange={(event) => set(index, { amount: event.target.value })} /></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    </div>
                    <p className='ux-note bpx-note'>For a price agreed later, leave the quantity empty and enter only the amount.</p>
                    <div className='bpx-fields'>
                        <Field label='Date' hint={badDate ? 'It cannot be in the future, before the invoice, or before the days you may post to.' : undefined}><input type='date' value={postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={(event) => setPostingDate(event.target.value)} /></Field>
                        <Field label='Why it is credited' wide hint='Printed on the credit note.'><textarea rows={2} value={reason} maxLength={500} disabled={busy} onChange={(event) => setReason(event.target.value)} /></Field>
                    </div>
                    {missing && total ? <p className='ux-note'>{missing}</p> : null}
                </>
            )}
        </SlideOver>
    )
}

export default CreditNoteForm
