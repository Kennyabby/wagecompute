import { useContext, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Empty, Field, Notice, Paged, SlideOver, TableRoom } from '../Shared/ui/kit'
import useWho from './useWho'
import { countOf, money, qty, showDate } from './inventoryFields'

// Transfer requests made on the old Transaction History page, before transfer
// orders existed. They sit in the shared approvals list until an approver
// decides them. Approving posts the stock at once; the server checks again
// that the person may approve transfers and rebuilds the lines at today's cost.
export const olderRequestsOf = (approvals) => (approvals || []).filter((a) => a.module === 'inventory' && a.section === 'posttransfer' && !a.approved && !a.message)

const linesOf = (request) => (request?.data?.entries || []).map((e, i) => ({ key: `${e.productId}-${i}`, productId: e.productId, name: e.productName || e.productId, quantity: Number(e.quantityToTransfer || 0), cost: Number(e.transferCost || 0) }))

const OlderRequests = ({ may, openKey, onOpen, onPosted }) => {
    const who = useWho()
    const { approvals, updateApproval, getApprovals, company, companyRecord, fetchServer, server } = useContext(ContextProvider)
    const waiting = useMemo(() => olderRequestsOf(approvals).sort((a, b) => Number(b.createdAt) - Number(a.createdAt)), [approvals])
    const open = waiting.find((a) => String(a.createdAt) === String(openKey)) || null
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    const [done, setDone] = useState('')

    const close = () => { setReason(''); setProblem(''); onOpen(null) }
    const approve = async () => {
        if (busy) return
        setBusy('approve'); setProblem('')
        try {
            const resp = await fetchServer('POST', { createdAt: open.createdAt, postingDate: open.postingDate }, 'inventory/postApprovedTransfer', server)
            if (resp?.err || resp?.error || resp?.alreadyPosted) { setProblem(resp?.mess || resp?.message || 'The request could not be approved.'); return }
            await getApprovals(company, companyRecord)
            setDone(`Approved and posted${resp?.documentNos?.length ? ` as ${resp.documentNos.join(', ')}` : ''}.`)
            close()
            onPosted()
        } catch (error) { setProblem(error.message || 'The request could not be approved.') }
        finally { setBusy('') }
    }
    const turnDown = async () => {
        if (busy) return
        if (!reason.trim()) { setProblem('Say why it is turned down, so the person who asked can fix it.'); return }
        setBusy('reject'); setProblem('')
        try {
            const resp = await updateApproval(company, 'inventory', 'posttransfer', { createdAt: open.createdAt, approvers: open.approvers || [], approved: false, message: reason.trim(), lastUpdatedBy: companyRecord?.emailid })
            if (resp?.err) { setProblem(resp.mess || 'The request could not be turned down.'); return }
            await getApprovals(company, companyRecord)
            setDone('Turned down. The person who asked is told why.')
            close()
        } catch (error) { setProblem(error.message || 'The request could not be turned down.') }
        finally { setBusy('') }
    }

    const lines = linesOf(open)
    return (
        <>
            <p className='ux-note'>Requests sent from the old Transaction History page, before transfer orders. They still need a decision.</p>
            {done ? <div className='ux-message'><Notice title={done} /></div> : null}
            <Card flush>
                {waiting.length ? (
                    <Paged rows={waiting} label='requests' keepAs='olderRequests'>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>From</th><th>To</th><th>Date</th><th>Asked by</th><th className='is-number'>Products</th><th className='is-end' /></tr></thead>
                            <tbody>{page.map((a) => (
                                <tr key={a.createdAt}>
                                    <td data-label='From'><button type='button' className='ux-row-button' data-row-open onClick={() => { setDone(''); onOpen(String(a.createdAt)) }}>{a.data?.fromWarehouse || 'Not given'}</button></td>
                                    <td data-label='To'>{a.data?.toWarehouse || 'Not given'}</td>
                                    <td data-label='Date'>{showDate(a.postingDate)}</td>
                                    <td data-label='Asked by'>{a.handlerId ? who(a.handlerId) : 'Not recorded'}</td>
                                    <td data-label='Products' className='is-number'>{(a.data?.entries || []).length}</td>
                                    <td className='is-end'><Button small onClick={() => { setDone(''); onOpen(String(a.createdAt)) }}>{may.approve ? 'Decide' : 'Open'}</Button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title='No older requests wait'>Every request from the old page has been decided. New transfers are written as transfer orders.</Empty>}
            </Card>

            {open ? (
                <SlideOver
                    title={`${open.data?.fromWarehouse || 'Not given'} to ${open.data?.toWarehouse || 'Not given'}`}
                    subtitle={`Older request, ${showDate(open.postingDate)}, asked by ${open.handlerId ? who(open.handlerId) : 'someone not recorded'}`}
                    onClose={close}
                    footer={may.approve ? (
                        <>
                            <Button onClick={turnDown} disabled={!!busy}>{busy === 'reject' ? 'Turning it down...' : 'Turn it down'}</Button>
                            <Button variant='primary' onClick={approve} disabled={!!busy}>{busy === 'approve' ? 'Posting...' : 'Approve and post'}</Button>
                        </>
                    ) : <Button onClick={close}>Close</Button>}
                >
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
                    {!may.approve ? <Notice title='Waiting for approval'>Someone who approves transfers decides it. Stock moves once it is approved.</Notice> : null}
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-number'>Quantity</th><th className='is-number'>Cost on the request</th></tr></thead>
                            <tbody>{lines.map((l) => <tr key={l.key}><td data-label='Product'>{l.name}<small className='inv-sub'>{l.productId}</small></td><td data-label='Quantity' className='is-number'>{qty(l.quantity)}</td><td data-label='Cost on the request' className='is-number'>{money(l.cost)}</td></tr>)}</tbody>
                        </table>
                    </TableRoom>
                    <p className='ux-note'>{countOf(lines.length, 'product', 'products')}. Approving posts them at today's cost, which can differ from the cost saved on the request.</p>
                    {may.approve ? (
                        <Field label='Reason, if you turn it down' hint='The person who asked sees this.'>
                            <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
                        </Field>
                    ) : null}
                </SlideOver>
            ) : null}
        </>
    )
}

export default OlderRequests
