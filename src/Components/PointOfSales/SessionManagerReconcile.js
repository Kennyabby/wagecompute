import React, { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import PaymentReceiptsModal from '../DashView/PaymentReceiptsModal'
import { humanise, whenText } from '../../Resources/sessionNotices'
import { loadReconciliation, totalsOf, businessDateOf } from '../../Resources/reconciliationData'
import { confirmAction } from '../../Resources/confirmAction'
import { Button, Loading, Notice } from '../Shared/ui/kit'
import { linesInWords, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt'
import { shortWords } from '../../Resources/paymentReceipts'
import SessionShortfalls from './SessionShortfalls'
import { IoCheckmarkCircle, IoCloseCircleOutline } from 'react-icons/io5'

// The last step before a Session Manager starts: the money taken and the
// debts and shortages incurred over the business day(s) the stopped Session
// Manager ran, laid out as the Payment Receipts view does
// (Resources/reconciliationData.js). Whoever runs it checks the figures
// against the bank for that date and approves, which starts the new Session
// Manager, or declines, which puts starting on hold for everyone until it is
// approved (wageserver /pos/sessionManager/reconcile).
const SessionManagerReconcile = ({ manager, onApproved, onClose, say, nameOf }) => {
    const { fetchServer, server, company, getSessionStart, getSessionEnd, sessionManagers } = useContext(ContextProvider)
    const [data, setData] = useState(null)
    const [loadError, setLoadError] = useState('')
    const [note, setNote] = useState('')
    const [saving, setSaving] = useState('')
    const staffDebt = useStaffDebt()
    const { accounts, defaultAccount } = useShortageAccounts()

    // The business days its sessions started on, the days their sales are
    // posted under. A Session Manager stopped after the next morning's
    // closing hour still covers one day when no session started that day.
    const from = businessDateOf(manager.start, getSessionStart)
    const [to, setTo] = useState(null)

    useEffect(() => {
        let cancelled = false
        const end = manager.end || Date.now()
        fetchServer('POST', { database: company, collection: 'POSSessions', prop: { start: { $gte: manager.start, $lte: end } }, project: { orders: 0 } }, 'getDocsDetails', server)
            .catch(() => null)
            .then((resp) => {
                const days = (Array.isArray(resp?.record) ? resp.record : []).map((s) => businessDateOf(s.start, getSessionStart))
                const last = days.reduce((max, day) => (day > max ? day : max), from)
                if (cancelled) return null
                setTo(last)
                return loadReconciliation({ fetchServer, server, company, from, to: last, getSessionStart, getSessionEnd, staffDebt: staffDebt.on, wording: (lines) => linesInWords(lines, accounts) })
            })
            .then((result) => { if (!cancelled && result) setData(result) })
            .catch((error) => { if (!cancelled) setLoadError(error.message || 'Could not load the figures for this Session Manager.') })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [manager.start, manager.end])

    // Another device may start the next Session Manager, or decide on this
    // one, while this is open. Once it has started there is nothing left to
    // approve here, so the window closes and says who started it.
    useEffect(() => {
        const next = (sessionManagers || []).filter((m) => Number(m.start) > Number(manager.start)).sort((a, b) => a.start - b.start)[0]
        if (!next) return
        say({ tone: 'info', title: 'The Session Manager is already running', message: `${nameOf(next.startedBy)} started it on another device, ${whenText(next.start)}. Nothing more needs approving here.`, next: 'Sessions can be started now.' })
        onClose(null)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionManagers])

    const receipts = data?.rows || []
    const totals = totalsOf(receipts)

    const decide = async (decision) => {
        setSaving(decision)
        const resp = await fetchServer('POST', { start: manager.start, decision, note, total: totals.received }, 'pos/sessionManager/reconcile', server).catch(() => null)
        setSaving('')
        if (resp?.ok) {
            if (decision === 'approved') {
                onApproved(resp.record, resp)
            } else {
                say({ tone: 'info', title: 'Reconciliation declined', message: `The Session Manager that started ${whenText(manager.start)} was declined${note ? `: ${note}` : '.'}`, next: 'No Session Manager can start until this is approved. Press Start Session Manager to open the figures again.' })
                onClose(resp.record)
            }
            return
        }
        // Offline the decision cannot be recorded. Approving is the usual
        // case and must not keep the business closed; a decline has to
        // reach the other devices to mean anything, so it waits.
        if (decision === 'approved' && typeof navigator !== 'undefined' && navigator.onLine === false) {
            if (await confirmAction('You are offline, so the approval cannot be recorded on the server now. Start the Session Manager anyway?')) onApproved(null)
            return
        }
        say({
            tone: resp?.alreadyStarted ? 'info' : 'error',
            title: resp?.alreadyStarted ? 'The Session Manager is already running' : 'The decision was not saved',
            message: humanise(resp?.mess || 'The server did not answer.', nameOf),
            next: resp?.alreadyStarted ? 'Sessions can be started now.' : 'Check the internet connection and press Approve or Decline again.',
        })
        if (resp?.alreadyStarted) onClose(null)
    }

    // A decision made on another device while this is open shows here too.
    const previous = ((sessionManagers || []).find((m) => m.start === manager.start) || manager).reconciliation
    const toShown = to || from
    const days = `${from}${toShown !== from ? ` to ${toShown}` : ''}`
    const notice = (
        <div className='sm-reconcile-notice'>
            <p>
                {`Check what was taken on ${days} (the Session Manager started ${new Date(manager.start).toLocaleString()}), against the bank and cash for those dates. `}
                Approve to start today&apos;s Session Manager. Decline to hold starting for everyone until it is resolved.
            </p>
            {previous?.status === 'declined' && (
                <Notice tone='bad' title='Declined earlier'>
                    {`Declined by ${previous.by} at ${new Date(previous.at).toLocaleString()}${previous.note ? `: ${previous.note}` : '.'} Check the figures again, then approve to start.`}
                </Notice>
            )}
            {!data && !loadError && <Loading label='Loading the figures' rows={1} />}
            <SessionShortfalls
                sessions={data?.sessions}
                accounts={accounts}
                defaultAccount={defaultAccount}
                mayChoose={staffDebt.mayChoose}
                nameOf={nameOf}
                onSaved={(saved) => setData((was) => ({ ...was, sessions: was.sessions.map((session) => (session.start === saved.start ? { ...session, ...saved } : session)), rows: was.rows.map((row) => (row.kind === 'shortfall' && row.sessionId === saved.start ? { ...row, paymentFor: shortWords({ ...was.sessions.find((session) => session.start === saved.start), ...saved }, (lines) => linesInWords(lines, accounts)) } : row)) }))}
            />
            {loadError && <Notice tone='bad' title='The figures did not load'>{`${loadError} Close this and press Start Session Manager again.`}</Notice>}
        </div>
    )

    // Above the figures, and kept in view while they scroll, so the choice
    // never sits on top of the tables.
    const actions = (
        <div className='sm-reconcile-bar'>
            <div className='sm-reconcile-totals'>
                <strong>{`Received ₦${totals.received.toLocaleString()}`}</strong>
                {staffDebt.on ? <span>{`Debts ₦${totals.debts.toLocaleString()} · Shortages ₦${totals.shortages.toLocaleString()}`}</span> : null}
                {staffDebt.on ? <span>{`Of those, recovered ₦${totals.recovered.toLocaleString()}, remaining ₦${totals.remaining.toLocaleString()}`}</span> : null}
                {!staffDebt.on || totals.shortfall ? <span>{`Short, put to accounts ₦${totals.shortfall.toLocaleString()}`}</span> : null}
                {!staffDebt.on && totals.debts ? <span>{`${staffDebt.unpaidLabel} ₦${totals.debts.toLocaleString()}`}</span> : null}
            </div>
            <label className='sm-reconcile-note'>
                <span>Note (optional, shown to everyone on a decline)</span>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder='For example: bank shows 12,000 less on transfers' />
            </label>
            <div className='sm-reconcile-actions'>
                <Button variant='danger' className='till-end-btn' disabled={!!saving || !data} onClick={() => decide('declined')}>
                    <IoCloseCircleOutline /> {saving === 'declined' ? 'Declining...' : 'Decline and hold starting'}
                </Button>
                <Button variant='primary' className='till-go' disabled={!!saving || !data} onClick={() => decide('approved')}>
                    <IoCheckmarkCircle /> {saving === 'approved' ? 'Approving...' : 'Approve and start'}
                </Button>
            </div>
        </div>
    )

    return (
        <PaymentReceiptsModal
            open
            onClose={() => onClose(null)}
            paymentReceipts={receipts}
            title={`Reconcile ${days} before starting`}
            fixedRange={{ from, to: toShown }}
            notice={notice}
            actions={actions}
        />
    )
}

export default SessionManagerReconcile
