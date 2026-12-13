import { useEffect, useState } from 'react'

// Shows an uploaded receipt or waybill, or the file just picked. Those can be
// a photo or a document, and a record keeps only the file's id, so a saved
// file is tried as a picture first and shown as a link when it is not one.
const UploadPreview = ({ src = '', fallbackHref = '', file = null, alt = 'file' }) => {
    const [localUrl, setLocalUrl] = useState('')
    const [notPicture, setNotPicture] = useState(false)

    useEffect(() => {
        if (!file) { setLocalUrl(''); return undefined }
        const url = URL.createObjectURL(file)
        setLocalUrl(url)
        return () => URL.revokeObjectURL(url)
    }, [file])

    const shown = src || localUrl
    useEffect(() => { setNotPicture(false) }, [shown])

    const pickedDocument = !src && file && !String(file.type || '').startsWith('image/')
    // The stored link comes from the record, so anything but a web address is
    // ignored.
    const href = src || (/^https:\/\//i.test(fallbackHref || '') ? fallbackHref : '') || localUrl
    if (!href) return null

    return (
        <a href={href} target='_blank' rel='noopener noreferrer'>
            {shown && !notPicture && !pickedDocument
                ? <img className='imgtag' src={shown} alt={alt} onError={() => setNotPicture(true)} />
                : <span className='reconcile-image-thumb'>{(!src && file?.name) || `Open ${alt}`}</span>}
        </a>
    )
}

export default UploadPreview
