import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import html2canvas from 'html2canvas'
import html2pdf from 'html2pdf.js'
import { Button } from '../ui/kit'
import './Billing.css'

// Shows an official document as the server rendered it (wageserver
// Resources/documentTheme.js): a bank transfer invoice, a payment receipt or
// a subscription order, the same page the tenant gets by email. The frame
// runs no script: the page is markup and styles only, and every value in it
// was escaped on the server. `title`, `fileName` and `note` default to the
// invoice's.
const InvoiceViewer = ({ invoice, html, onClose, onEmail = null, emailedTo = '', title = '', fileName = '', note = '' }) => {
    const heading = title || `Invoice ${invoice?.invoiceNumber || ''}`
    const frame = useRef(null)
    const [sending, setSending] = useState(false)
    const [sentTo, setSentTo] = useState(emailedTo)
    const [downloading, setDownloading] = useState(false)
    const [downloadError, setDownloadError] = useState('')

    // A PDF file of the invoice, saved straight to the device. The invoice is
    // captured inside its own frame, where its styles are: html2pdf on its own
    // copies the markup into this page, which would lose them. The logo is
    // switched to this site's own copy first, because an image from another
    // address is left out of a capture; html2canvas reads currentSrc, so it
    // waits until the new one has loaded. Polled, since the frame runs no
    // script and load events there are not relied on.
    const download = async () => {
        const doc = frame.current?.contentDocument
        const sheet = doc?.querySelector('.sheet')
        if (!sheet) return
        setDownloading(true)
        setDownloadError('')
        try {
            const logo = sheet.querySelector('.brand img')
            const ownLogo = `${window.location.origin}/enterprisecompute.png`
            if (logo && logo.src !== ownLogo) logo.src = ownLogo
            for (let i = 0; logo && i < 50 && !(logo.complete && logo.naturalWidth && logo.currentSrc === ownLogo); i += 1) {
                // eslint-disable-next-line no-await-in-loop
                await new Promise((resolve) => setTimeout(resolve, 100))
            }
            const canvas = await html2canvas(sheet, { scale: 2, backgroundColor: '#ffffff', logging: false })
            await html2pdf().set({
                margin: 8,
                filename: fileName || `${invoice?.invoiceNumber || 'invoice'}.pdf`,
                image: { type: 'jpeg', quality: 0.95 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                pagebreak: { mode: ['css', 'legacy'] },
            }).from(canvas, 'canvas').save()
        } catch (e) {
            setDownloadError('The PDF could not be made here. Use Print and choose "Save as PDF" instead.')
        } finally {
            setDownloading(false)
        }
    }

    const print = () => {
        try {
            frame.current?.contentWindow?.focus()
            frame.current?.contentWindow?.print()
        } catch (e) {
            // Some browsers refuse printing a frame; a new window always works.
            const win = window.open('', '_blank')
            if (win) {
                win.document.open()
                win.document.write(html)
                win.document.close()
                win.focus()
                win.print()
            }
        }
    }

    const email = async () => {
        if (!onEmail) return
        setSending(true)
        const to = await onEmail(invoice)
        setSending(false)
        if (to) setSentTo(to)
    }

    // On <body>, so it covers the module menu whichever page opens it.
    return createPortal(
        <div className='ux billing-invoice-overlay' role='dialog' aria-modal='true' aria-label={heading}>
            <div className='billing-invoice-modal'>
                <div className='billing-invoice-bar'>
                    <div>
                        <strong>{heading}</strong>
                        <span>{note || (sentTo ? `A copy was emailed to ${sentTo}. You will get an automated email once the payment is confirmed.` : 'Pay by bank transfer using the details on the invoice.')}</span>
                        {downloadError && <span className='billing-invoice-error'>{downloadError}</span>}
                    </div>
                    <div className='billing-invoice-actions'>
                        <Button variant='primary' onClick={download} disabled={downloading}>{downloading ? 'Preparing PDF...' : 'Download PDF'}</Button>
                        <Button onClick={print}>Print</Button>
                        {onEmail && <Button onClick={email} disabled={sending}>{sending ? 'Sending...' : 'Email it again'}</Button>}
                        <Button onClick={onClose}>Close</Button>
                    </div>
                </div>
                <iframe ref={frame} className='billing-invoice-frame' title={heading} srcDoc={html} sandbox='allow-same-origin allow-modals' />
            </div>
        </div>,
        document.body
    )
}

export default InvoiceViewer
