import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, Field, Notice, Tag } from '../Shared/ui/kit'
import { showWhen } from './inventoryFields'

// Shared by every record that waits for approval in its own collection:
// production orders, damage and loss notes, stock count requests and asset
// requests. The rules are the server's (wageserver UserModule/Approvals/
// rankChain.js); the screens only decide what to offer.

export const STATUS = {
    draft: { label: 'Draft', tone: '' },
    requested: { label: 'Waiting for approval', tone: 'warn' },
    posting: { label: 'Posting', tone: 'warn' },
    rejected: { label: 'Turned down', tone: 'bad' },
    posted: { label: 'Posted', tone: 'good' },
    withdrawn: { label: 'Withdrawn', tone: '' },
}

export const StatusTag = ({ status }) => {
    const known = STATUS[status] || { label: status || 'Posted', tone: status ? '' : 'good' }
    return <Tag tone={known.tone}>{known.label}</Tag>
}

const lower = (value) => String(value || '').trim().toLowerCase()

export const topRankOf = (record) => (record?.approvals || []).reduce((most, a) => Math.max(most, Number(a?.level) || 0), 0)

export const isFinalRank = (rank) => !!rank && rank.level >= rank.final

// The same test the server makes before it records a decision.
export const canDecide = (record, me, rank) => !!rank && record?.status === 'requested'
    && lower(record.requestedBy) !== lower(me)
    && !(record.approvals || []).some((a) => lower(a?.by) === lower(me))
    && rank.level > topRankOf(record)

export const useMe = () => {
    const { companyRecord } = useContext(ContextProvider)
    return companyRecord?.emailid || ''
}

/** Rows for a facts list: who asked, each approval with its rank, the decision and the posting. */
export const ApprovalFacts = ({ record, who }) => (
    <>
        {record.requestedBy ? <div><dt>Asked by</dt><dd>{who(record.requestedBy)}<small className='inv-sub'>{showWhen(record.requestedAt)}</small></dd></div> : null}
        {(record.approvals || []).map((a, i) => (
            <div key={`${a.by}-${a.at}-${i}`}><dt>{`Approved at rank ${a.level}`}</dt><dd>{who(a.by)}<small className='inv-sub'>{showWhen(a.at)}{a.note ? `, ${a.note}` : ''}</small></dd></div>
        ))}
        {record.status === 'rejected' && record.decidedBy ? <div><dt>Turned down by</dt><dd>{who(record.decidedBy)}<small className='inv-sub'>{showWhen(record.decidedAt)}</small></dd></div> : null}
        {record.approvedBy ? <div><dt>Approved by</dt><dd>{who(record.approvedBy)}<small className='inv-sub'>{record.approvedAt ? showWhen(record.approvedAt) : 'Time not recorded'}</small></dd></div> : null}
        {record.postedBy ? <div><dt>Posted by</dt><dd>{who(record.postedBy)}<small className='inv-sub'>{showWhen(record.postedAt)}</small></dd></div> : null}
    </>
)

/** What a waiting record is waiting for, and why it was turned down. */
export const ApprovalNotices = ({ record, me, rank, who, mine }) => {
    if (record.status === 'rejected' && record.decisionNote) {
        return <div className='ux-message'><Notice tone='warn' title={`Turned down by ${who(record.decidedBy)}${record.decidedAt ? `, ${showWhen(record.decidedAt)}` : ''}`}>{record.decisionNote}{mine ? ' Change it and send it again, or withdraw it.' : ''}</Notice></div>
    }
    if (record.status !== 'requested') return null
    const top = topRankOf(record)
    const decides = canDecide(record, me, rank)
    return (
        <>
            {record.lastProblem ? <div className='ux-message'><Notice tone='warn' title='The last approval could not post it'>{record.lastProblem}</Notice></div> : null}
            {!decides ? <div className='ux-message'><Notice title='Waiting for approval'>{top ? `It has approval up to rank ${top} and waits for an approver above rank ${top}.` : 'Someone on the approval rules decides it.'} Nothing is posted until it is fully approved.</Notice></div> : null}
            {decides && !isFinalRank(rank) ? <div className='ux-message'><Notice title={`You approve at rank ${rank.level} of ${rank.final}`}>Your approval is recorded and it then waits for an approver above your rank. It posts when the final rank approves it.</Notice></div> : null}
        </>
    )
}

/** Approve, or turn down with a reason. */
export const DecideDialog = ({ name, describe, rank, approve, busy, problem, onSubmit, onClose }) => {
    const [note, setNote] = useState('')
    const final = isFinalRank(rank)
    return (
        <Dialog
            title={approve ? `${final ? 'Approve and post' : 'Approve'} ${name}?` : `Turn down ${name}?`}
            onClose={onClose}
            onSubmit={() => onSubmit(note.trim())}
            footer={<><Button onClick={onClose}>Not yet</Button><Button variant={approve ? 'primary' : 'danger'} type='submit' disabled={busy || (!approve && !note.trim())}>{busy ? 'Saving...' : approve ? (final ? 'Approve and post' : `Approve at rank ${rank?.level}`) : 'Turn it down'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
            {describe ? <p>{describe}</p> : null}
            {approve && !final ? <p className='ux-note'>{`Your approval at rank ${rank?.level} is recorded. It posts when someone at rank ${rank?.final} approves it.`}</p> : null}
            <Field label={approve ? 'Note (optional)' : 'Why it is turned down'} hint={approve ? '' : 'The person who asked sees this and can fix it.'}>
                <textarea rows={3} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
            </Field>
        </Dialog>
    )
}
