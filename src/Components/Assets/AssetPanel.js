import { IoArrowBack } from 'react-icons/io5'
import { Button, Empty, Notice, Paged, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { CostLineWords } from '../Shared/costLines'
import { vatWords } from '../Shared/vat'
import { showDate } from '../Employees/employeeFields'
import { inUse, methodLabel, money, nameOf, plannedMonths, round2, stateOf } from './assetFields'

/**
 * One asset: what it is, what it cost and is worth now, every month of
 * depreciation posted and the next ones, and how it left if it did.
 */
const AssetPanel = ({
    asset, depreciations, disposal, may, who = (login) => login, finalPost, waiting, waitingOther, onOpenRequest, busy, problem, from, onBack, vendorLink, personLink,
    onEdit, onDelete, onPost, onDepreciate, onDispose, onPay, onDownload, onClose, onOpenOrder, onUse, costChanges = [],
}) => {
    const state = stateOf(asset)
    const draft = asset.status === 'draft'
    // A draft sent for approval is frozen until the request is decided or withdrawn.
    const pending = draft && (!!asset.pendingRequestId || !!waiting)
    const pendingId = waiting?._id || asset.pendingRequestId
    const using = inUse(asset)
    const mine = depreciations.filter((row) => row.assetId === String(asset._id))
    const planned = plannedMonths(asset, 12)
    const open = vendorLink && asset.vendorId ? vendorLink(asset.vendorId) : undefined
    const person = personLink && asset.custodian ? personLink(asset.custodian) : undefined
    const left = round2(Math.max((Number(asset.acquisitionCost) || 0) - (Number(asset.depreciated) || 0) - (Number(asset.residualValue) || 0), 0))
    const left0 = disposal?.corrected || disposal || {}
    const facts = [
        ['ID', asset.assetNo],
        ['State', <Tag tone={state.tone}>{state.label}</Tag>],
        ['Group', asset.groupName || 'No group'],
        ['Serial number', asset.serialNo || '-'],
        ['Where it is', asset.location || '-'],
        ['Looked after by', asset.custodian ? (person ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={person}>{nameOf(asset.custodianName, asset.custodian)}</button> : nameOf(asset.custodianName, asset.custodian)) : 'No one in particular'],
        ['Bought from', asset.vendorId ? (open ? <button type='button' className='ux-row-button' title='Open the vendor under Customers and Vendors' onClick={open}>{nameOf(asset.supplier, asset.vendorNo)}</button> : nameOf(asset.supplier, asset.vendorNo)) : asset.supplier || '-'],
        ['Bought on', showDate(asset.purchaseDate) || '-'],
        ['Booked on', showDate(asset.postingDate) || '-'],
        ['Posted', asset.postedAt ? `${showDate(new Date(asset.postedAt).toISOString().slice(0, 10))}${asset.postedBy ? ` by ${who(asset.postedBy)}` : ''}` : 'Not yet'],
        ...(asset.requestedBy ? [['Asked by', who(asset.requestedBy)]] : []),
        ...(asset.approvedBy ? [['Approved by', `${who(asset.approvedBy)}${asset.approvedAt ? `, ${showDate(new Date(asset.approvedAt).toISOString().slice(0, 10))}` : ''}`]] : (asset.status !== 'draft' ? [['Approved by', 'Posted before approvals']] : [])),
        ...(asset.vat ? [['Price', money(asset.price)], ['VAT', `${vatWords(asset.vat)}${asset.vat.tax ? `: ${money(asset.vat.tax)}` : ''}${asset.vat.claimed ? `, ${money(asset.vat.claimed)} claimed back` : ''}${asset.vatWithheld ? '. Kept back for the tax office' : ''}`]] : []),
        ['Method', `${methodLabel(asset.depreciationMethod)}${asset.depreciationMethod === 'straight-line' ? `, over ${asset.usefulLifeMonths} months` : asset.depreciationMethod === 'reducing-balance' ? `, ${asset.annualDepreciationRate}% a year` : ''}`],
        ['Residual value', money(asset.residualValue)],
        ...(asset.orderId ? [
            ['Order', onOpenOrder ? <button type='button' className='ux-row-button ux-id' title='Open the order' onClick={() => onOpenOrder(asset.orderId)}>{asset.orderNo}</button> : asset.orderNo],
            ['Received', `${showDate(asset.postingDate)} by ${who(asset.receivedBy)}, ${asset.receiptNo}`],
            ['Invoiced', Number(asset.notInvoiced?.cost) > 0 ? 'Not yet' : asset.billNo ? `${asset.billNo}, ${showDate(asset.invoicedOn)} by ${who(asset.invoicedBy)}` : '-'],
            ['In use from', asset.inUseDate ? showDate(asset.inUseDate) : 'Not yet'],
            ...(asset.units > 1 ? [['How many', `${asset.units}, kept as one record`]] : []),
        ] : draft ? [] : [['Received and invoiced', `Together${asset.postedBy ? `, by ${who(asset.postedBy)}` : ''}`]]),
        ...(asset.orderId ? [] : [['Paid when bought', round2(asset.paidAmount) > 0 ? `${money(asset.paidAmount)} from ${asset.paymentMethod || '-'}` : 'Nothing'],
        ['Paid since', round2(asset.paidLater) > 0 ? `${money(asset.paidLater)}${asset.lastPaid ? `, last on ${showDate(asset.lastPaid)}` : ''}` : '-']]),
        ['Next depreciation', using ? (asset.nextDepreciationDate ? showDate(asset.nextDepreciationDate) : 'None, it is written down') : '-'],
        ...(asset.costLines?.length ? [['Cost lines', <CostLineWords ids={asset.costLines} />]] : []),
        ...(asset.description ? [['Description', asset.description]] : []),
    ]

    return (
        <SlideOver
            wide
            className='ast-panel'
            title={asset.name}
            subtitle={`${asset.assetNo}, ${state.label.toLowerCase()}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                    {draft && !pending ? <Button variant='danger' className='ux-push' disabled={busy} onClick={onDelete}>Delete draft</Button> : <span className='ux-push' />}
                    {pending && onOpenRequest && pendingId ? <Button onClick={() => onOpenRequest(String(pendingId))}>Open the request</Button> : null}
                    {draft ? (pending ? null : <Button disabled={busy} onClick={onEdit}>Change</Button>) : <Button disabled={busy} onClick={onDownload}>Download PDF</Button>}
                    {asset.status === 'received' && onUse ? <Button variant='primary' disabled={busy} onClick={onUse}>Put into use</Button> : null}
                    {using && may.post && !waitingOther ? <Button disabled={busy} onClick={onDispose}>Dispose of it</Button> : null}
                    {using && may.depreciate && left > 0 && !waitingOther ? <Button disabled={busy} onClick={onDepreciate}>Post depreciation</Button> : null}
                    {round2(asset.owed) > 0 && onPay ? <Button variant={draft ? 'secondary' : 'primary'} disabled={busy} onClick={onPay}>Pay the vendor</Button> : null}
                    {draft && may.post && !pending ? <Button variant='primary' disabled={busy} onClick={onPost}>{busy ? 'Sending...' : finalPost ? 'Approve and post' : 'Send for approval'}</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {pending ? <div className='ux-message'><Notice tone='warn' title={`Waiting for approval${waiting?.requestNo ? `, ${waiting.requestNo}` : ''}`} action={onOpenRequest && pendingId ? <Button small onClick={() => onOpenRequest(String(pendingId))}>Open the request</Button> : null}>It is booked once the final approver agrees. Withdraw the request to change or delete it.</Notice></div> : null}
            {waitingOther ? <div className='ux-message'><Notice tone='warn' title={`${waitingOther.kind === 'dispose' ? 'A disposal' : 'Depreciation'} is waiting for approval, ${waitingOther.requestNo}`} action={onOpenRequest ? <Button small onClick={() => onOpenRequest(String(waitingOther._id))}>Open the request</Button> : null}>Nothing more can be sent for this asset until it is decided or withdrawn.</Notice></div> : null}
            {draft && !pending && !may.post ? <div className='ux-message'><Notice title='Waiting to be posted'>Someone who may post assets puts it in the books. Until then it can be changed or deleted.</Notice></div> : null}
            {Number(asset.notInvoiced?.cost) > 0 ? <div className='ux-message'><Notice title='Waiting for the vendor&apos;s invoice'>{money(asset.notInvoiced.cost)} of its cost is what was expected when it came in. The invoice can change it, and the depreciation charged so far with it.</Notice></div> : null}
            {asset.status === 'returned' ? <div className='ux-message'><Notice title='Its receipt was taken back'>{asset.returnedReason}</Notice></div> : null}
            {asset.status === 'disposed' && disposal ? (
                <div className='ux-message'>
                    <Notice title={`Disposed of on ${showDate(disposal.postingDate)}, ${disposal.documentNo}`}>
                        {disposal.saleProceeds > 0 ? `Sold for ${money(disposal.saleProceeds)}${disposal.buyer ? ` to ${disposal.buyer}` : ''}, into ${disposal.paymentMethod}${disposal.vat?.tax ? `, with ${money(disposal.vat.tax)} of VAT in it` : ''}. ` : 'Retired with nothing received. '}
                        Its book value then was {money(left0.carryingAmount)}, so it {left0.gainLoss > 0 ? `made a gain of ${money(left0.gainLoss)}` : left0.gainLoss < 0 ? `made a loss of ${money(-left0.gainLoss)}` : 'made no gain or loss'}.{disposal.corrected ? ` Corrected by its invoice, ${disposal.corrected.changeNo}.` : ''}{disposal.approvedBy ? ` Asked by ${who(disposal.requestedBy)}, approved by ${who(disposal.approvedBy)}.` : ''}
                    </Notice>
                </div>
            ) : null}
            <div className='ux-stats ast-stats'>
                <Stat label='Cost' value={money(asset.acquisitionCost)} note={Number(asset.notInvoiced?.cost) > 0 ? 'Expected, not invoiced yet' : undefined} />
                <Stat label='Depreciated' value={money(asset.depreciated)} note={`${mine.length} month${mine.length === 1 ? '' : 's'} posted`} />
                <Stat label='Book value' value={money(asset.bookValue)} note={asset.status === 'disposed' ? 'Left the books' : draft ? 'Once posted' : `${money(left)} still to depreciate`} />
                <Stat label='Owed to vendor' value={money(asset.owed)} tone={round2(asset.owed) > 0 ? 'warn' : ''} note={asset.orderId ? 'See its order' : asset.vendorId ? (round2(asset.owed) > 0 ? 'Not yet paid' : 'Nothing owed') : 'No vendor'} />
            </div>
            <dl className='ux-facts ast-facts'>
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>

            {costChanges.length ? (
                <>
                    <h3 className='ast-heading'>Changes to its cost</h3>
                    <div className='ux-card ast-scroll'><table className='ux-table'>
                        <thead><tr><th>ID</th><th>Date</th><th>Why</th><th>Invoice</th><th className='is-number'>Change</th></tr></thead>
                        <tbody>{costChanges.map((row) => <tr key={row._id}><td><span className='ux-id'>{row.changeNo}</span></td><td><span className='ux-date'>{showDate(row.postingDate)}</span></td><td>{row.why}<small className='ast-sub'>{who(row.createdBy)}</small></td><td><span className='ux-id'>{row.billNo || '-'}</span></td><td className='is-number'>{row.amount > 0 ? '+' : ''}{money(row.amount)}</td></tr>)}</tbody>
                    </table></div>
                </>
            ) : null}

            <h3 className='ast-heading'>Depreciation posted</h3>
            {mine.length ? (
                <div className='ux-card ast-scroll'>
                    <Paged rows={mine} label='months' size={12}>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Month</th><th>Reference</th><th>How</th><th>Approved by</th><th className='is-number'>Amount</th></tr></thead>
                            <tbody>{shown.map((row) => <tr key={row._id}><td><span className='ux-date'>{showDate(row.postingDate)}</span></td><td><span className='ux-id'>{row.referenceNo}</span></td><td>{row.type === 'correction' ? 'Corrected by the invoice' : row.type === 'automatic' ? 'Worked out' : 'Entered by hand'}{row.notes ? `, ${row.notes}` : ''}</td><td>{row.approvedBy ? who(row.approvedBy) : '-'}</td><td className='is-number'>{money(row.amount)}</td></tr>)}</tbody>
                        </table>
                    )}</Paged>
                </div>
            ) : <Empty title='None yet'>{draft ? 'Depreciation starts the month after it is booked.' : asset.status === 'received' ? 'Depreciation starts the month after it is put into use.' : using ? 'Post depreciation, or run it for every asset from the page.' : 'Nothing was posted before it left.'}</Empty>}

            {planned.length ? (
                <>
                    <h3 className='ast-heading'>The next months</h3>
                    <p className='ux-note ast-note'>As worked out now. Each month is posted only when someone runs or posts it.</p>
                    <div className='ux-card ast-scroll'>
                        <table className='ux-table'>
                            <thead><tr><th>Month</th><th className='is-number'>Amount</th><th className='is-number'>Book value after</th></tr></thead>
                            <tbody>{planned.map((row) => <tr key={row.date}><td><span className='ux-date'>{showDate(row.date)}</span></td><td className='is-number'>{money(row.amount)}</td><td className='is-number'>{money(row.bookValue)}</td></tr>)}</tbody>
                        </table>
                    </div>
                </>
            ) : null}
        </SlideOver>
    )
}

export default AssetPanel
