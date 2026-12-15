import { useContext, useState } from 'react'
import ContextProvider from '../ContextProvider'
import { Button, Dialog, Field } from '../../Components/Shared/ui/kit'
import './ApprovalBox.css'

// What each kind of request is called on screen. Sections are stored in
// whatever case the module sent, so they are matched in lower case.
const WHAT = {
    postsales: 'a sales posting',
    addsalesproduct: 'products added to a sale',
    postrecovery: 'a debt recovery',
    postrentals: 'a rental',
    postaccommodation: 'an accommodation payment',
    postpurchase: 'a purchase',
    postexpense: 'an expense',
    posttransfer: 'a stock transfer',
    postattendance: 'an attendance month',
    postpayroll: 'a payroll',
}
export const requestName = (section) => WHAT[String(section || '').toLowerCase()] || 'this request'

/**
 * The answer to a request for approval, used by every module. The decision
 * itself is sent by postApprovalUpdate (App.js), and the server checks again
 * that the person deciding may approve it and did not send it.
 *
 * details: optional [label, value] pairs saying what is being decided.
 * waits: postApprovalUpdate returns a promise, and the box stays open, busy,
 * until it settles.
 */
const ApprovalBox = ({ onClose, postApprovalUpdate, module, section, title, details = [], waits = false, busy: outsideBusy = false }) => {
    const { setApprovalStatus, approvalMessage, setApprovalMessage, companyRecord } = useContext(ContextProvider)
    // Nothing is picked until the person picks it.
    const [chosen, setChosen] = useState(null)
    const [working, setWorking] = useState(false)
    const [tried, setTried] = useState(false)
    const busy = working || outsideBusy
    const reason = approvalMessage || ''
    const approving = chosen === 'approve'

    const pick = (answer) => {
        setChosen(answer)
        setApprovalStatus(answer === 'approve')
        if (answer === 'approve') setApprovalMessage('')
    }
    const submit = async () => {
        setTried(true)
        if (busy || !chosen || (!approving && !reason.trim())) return
        if (!waits) {
            postApprovalUpdate()
            onClose()
            return
        }
        setWorking(true)
        try { await postApprovalUpdate() } finally { setWorking(false) }
    }

    return (
        <Dialog
            title={title || `Approve or reject ${requestName(section)}`}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={submit}
            footer={(
                <div className='appr-foot'>
                    <Button disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant={chosen === 'reject' ? 'danger' : 'primary'} type='submit' disabled={busy || !chosen}>
                        {busy ? 'Sending...' : chosen === 'reject' ? 'Reject' : chosen === 'approve' ? 'Approve' : 'Choose an answer'}
                    </Button>
                </div>
            )}
        >
            {details.length ? (
                <dl className='appr-details'>
                    {details.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || '-'}</dd></div>)}
                </dl>
            ) : null}
            <fieldset className='appr-choice' disabled={busy}>
                <legend>Your answer</legend>
                <label className={`appr-option${chosen === 'approve' ? ' is-on' : ''}`}>
                    <input type='radio' name='appr-answer' checked={chosen === 'approve'} onChange={() => pick('approve')} />
                    <span><b>Approve</b><small>It can then be posted, or is posted at once where Settings says so.</small></span>
                </label>
                <label className={`appr-option${chosen === 'reject' ? ' is-on' : ''}`}>
                    <input type='radio' name='appr-answer' checked={chosen === 'reject'} onChange={() => pick('reject')} />
                    <span><b>Reject</b><small>The person who sent it sees your reason and can send it again.</small></span>
                </label>
            </fieldset>
            {chosen === 'reject' ? (
                <Field label='Reason' hint={tried && !reason.trim() ? 'Say why, so it can be put right.' : 'Shown to the person who sent it.'}>
                    <textarea rows={3} maxLength={500} value={reason} disabled={busy} onChange={(event) => setApprovalMessage(event.target.value)} />
                </Field>
            ) : null}
            <p className='ux-note appr-who'>Answering as {companyRecord?.emailid || 'you'}{module ? `, in ${String(module).toLowerCase()}` : ''}.</p>
        </Dialog>
    )
}

export default ApprovalBox
