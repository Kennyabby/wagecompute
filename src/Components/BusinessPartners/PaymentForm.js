import { useEffect, useMemo, useState } from 'react'
import { Button, Dialog, Field, Notice, Picture } from '../Shared/ui/kit'
import { PROOF_TYPES, money, nameOf, proofAllowed, round2, today } from './partnerFields'
import { twoDp } from '../../Resources/twoDp'

/**
 * Money received from a customer or paid to a vendor, against one open
 * invoice or bill or on account. Paying for a purchase is done from the
 * purchase itself, so the amount is tied to what was received there.
 */
const PaymentForm = ({ kind, partners, partnerId: firstPartner = '', against: firstAgainst = '', openDocs, methods, minDate = '', busy, problem, onSave, onClose }) => {
    const vendor = kind === 'paid'
    const number = vendor ? 'vendorNo' : 'customerNo'
    const [partnerId, setPartnerId] = useState(firstPartner)
    const [against, setAgainst] = useState(firstAgainst)
    const [amount, setAmount] = useState('')
    const [payPoint, setPayPoint] = useState(methods.length === 1 ? methods[0].name : '')
    const [postingDate, setPostingDate] = useState(today())
    const [reference, setReference] = useState('')
    const [notes, setNotes] = useState('')
    const [file, setFile] = useState(null)
    const [fileProblem, setFileProblem] = useState('')
    const [keptBack, setKeptBack] = useState('')
    const [tried, setTried] = useState(false)

    const open = useMemo(() => openDocs.filter((doc) => doc.partnerId === partnerId && doc.owed > 0.005), [openDocs, partnerId])
    const doc = open.find((entry) => entry.id === against)
    // A document chosen on the way in fills the amount, as it is what is owed.
    useEffect(() => { if (doc && !amount) setAmount(String(doc.owed)) }, [doc?.id]) // eslint-disable-line react-hooks/exhaustive-deps
    const preview = useMemo(() => (file && String(file.type).startsWith('image/') && !/heic|heif/i.test(file.type) ? URL.createObjectURL(file) : ''), [file])
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

    const value = round2(amount)
    const partner = partners.find((entry) => entry._id === partnerId)
    // Customers who pay the VAT to the tax office themselves (s.154). What
    // they kept back is part of what settles the invoice.
    const keeps = !vendor && partner?.withholdsVat === true && !!doc
    const kept = keeps ? round2(keptBack) : 0
    const allKept = kept > 0 && kept >= value - 0.005
    const over = !!doc && value > doc.owed + 0.005
    const future = postingDate > today()
    const early = !!minDate && postingDate < minDate
    const problems = [
        !partnerId && `Choose the ${vendor ? 'vendor' : 'customer'}.`,
        !(value > 0) && 'Enter the amount.',
        over && `Only ${money(doc.owed)} is still owed on ${doc.id}.`,
        kept > value + 0.005 && 'The VAT they kept back is part of the amount, so it cannot be more than it.',
        !payPoint && !allKept && 'Choose the payment method.',
        future && 'A date in the future cannot be used.',
        early && 'Without backlog access only today can be used.',
    ].filter(Boolean)

    const choose = (event) => {
        const picked = event.target.files?.[0] || null
        event.target.value = ''
        if (!picked) return
        if (!proofAllowed(picked)) { setFileProblem('Choose a photo or a PDF of 10 MB or less. Other files cannot be used as proof.'); return }
        setFileProblem('')
        setFile(picked)
    }
    const submit = () => {
        setTried(true)
        if (problems.length || busy) return
        onSave({
            partnerId,
            [vendor ? 'billNo' : 'invoiceNo']: doc ? doc.id : '',
            amount: value,
            ...(kept ? { vatWithheld: kept } : {}),
            payPoint,
            postingDate,
            [vendor ? 'receiptNo' : 'reference']: reference.trim(),
            notes: notes.trim(),
        }, file)
    }

    return (
        <Dialog
            wide
            title={vendor ? `Pay ${partner?.name || 'a vendor'}` : `Payment from ${partner?.name || 'a customer'}`}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={submit}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? (file ? 'Uploading...' : 'Recording...') : `Record ${money(value)}`}</Button></>}
        >
            <p className='ux-note'>{vendor ? 'Posted to the accounts when it is recorded. To pay for a purchase, open it in Purchases.' : 'Posted to the accounts when it is recorded.'}</p>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not recorded'><span role='alert'>{problem}</span></Notice></div> : null}
            {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Before it can be recorded' action={over ? <Button small onClick={() => setAmount(String(doc.owed))}>Use {money(doc.owed)}</Button> : null}>{problems.map((text) => <span key={text} className='bpx-line-note' role='alert'>{text}</span>)}</Notice></div> : null}
            {!methods.length ? <div className='ux-message'><Notice tone='warn' title='No payment methods'>Settings has no payment method offered for {vendor ? 'purchases or expenses' : 'sales'}. Ask a workspace admin to add one under Payment Methods.</Notice></div> : null}

            <div className='bpx-fields'>
                <Field label={vendor ? 'Vendor' : 'Customer'}>
                    <select value={partnerId} disabled={busy || !!firstPartner} onChange={(event) => { setPartnerId(event.target.value); setAgainst('') }}>
                        <option value=''>Choose {vendor ? 'a vendor' : 'a customer'}</option>
                        {partners.map((entry) => <option key={entry._id} value={entry._id}>{nameOf(entry.name, entry[number])}</option>)}
                    </select>
                </Field>
                <Field label='Against' hint={partnerId && !open.length ? `Nothing is open, so it goes on account.` : 'On account means it is not tied to one document. It still lowers what is owed.'}>
                    <select value={against} disabled={busy || !partnerId} onChange={(event) => { setAgainst(event.target.value); setAmount('') }}>
                        <option value=''>On account</option>
                        {open.map((entry) => <option key={entry.id} value={entry.id}>{entry.id}, {money(entry.owed)} still owed</option>)}
                    </select>
                </Field>
                <Field label='Amount' hint={doc ? `${money(doc.owed)} is still owed on ${doc.id}.` : undefined}>
                    <input type='number' min='0' step='any' inputMode='decimal' value={twoDp(amount)} disabled={busy} onChange={(event) => setAmount(event.target.value)} />
                </Field>
                {keeps ? (
                    <Field label='VAT they kept back' hint={kept > 0 && !allKept ? `${money(value - kept)} reached you. Both settle the invoice.` : 'Part of the amount above. Leave it empty if they paid you the VAT.'}>
                        <input type='number' min='0' step='any' inputMode='decimal' value={twoDp(keptBack)} disabled={busy} onChange={(event) => setKeptBack(event.target.value)} />
                    </Field>
                ) : null}
                <Field label={vendor ? 'Paid from' : 'Paid into'}>
                    <select value={payPoint} disabled={busy} onChange={(event) => setPayPoint(event.target.value)}>
                        <option value=''>Choose a payment method</option>
                        {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                    </select>
                </Field>
                <Field label='Date paid' hint={future ? 'A date in the future cannot be used.' : early ? 'Without backlog access only today can be used.' : undefined}>
                    <input type='date' value={postingDate} min={minDate || undefined} max={today()} disabled={busy} onChange={(event) => setPostingDate(event.target.value)} />
                </Field>
                <Field label='Reference' hint='Optional, such as a transfer or teller number.'>
                    <input value={reference} maxLength={80} disabled={busy} onChange={(event) => setReference(event.target.value)} />
                </Field>
                <Field label='Notes' wide hint='Optional.'>
                    <input value={notes} maxLength={300} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
                </Field>
            </div>

            <h3 className='bpx-heading'>Proof of payment</h3>
            {file ? (preview ? <Picture src={preview} alt='The proof chosen' note='Uploaded when the payment is recorded' /> : <div className='ux-picture is-empty'>{file.name}, uploaded when the payment is recorded</div>) : null}
            <div className='bpx-buttons'>
                <label className={`ux-btn is-small${busy ? ' is-disabled' : ''}`}>
                    {file ? 'Choose another file' : 'Choose a photo or PDF'}
                    <input className='bpx-file' type='file' accept={PROOF_TYPES} disabled={busy} onChange={choose} />
                </label>
                {file ? <Button small variant='quiet' disabled={busy} onClick={() => setFile(null)}>Leave it out</Button> : null}
            </div>
            {fileProblem ? <p className='bpx-error' role='alert'>{fileProblem}</p> : <p className='ux-note'>Optional. A photo or a PDF up to 10 MB. Photos from an iPhone are turned into JPEG first.</p>}
        </Dialog>
    )
}

export default PaymentForm
