import { IoArrowBack } from 'react-icons/io5'
import { Button, Empty, Notice, Paged, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { inUse, methodLabel, money, nameOf, plannedMonths, round2, stateOf } from './assetFields'

/**
 * One asset: what it is, what it cost and is worth now, every month of
 * depreciation posted and the next ones, and how it left if it did.
 */
const AssetPanel = ({
    asset, depreciations, disposal, may, busy, problem, from, onBack, vendorLink, personLink,
    onEdit, onDelete, onPost, onDepreciate, onDispose, onPay, onDownload, onClose,
}) => {
    const state = stateOf(asset)
    const draft = asset.status === 'draft'
    const using = inUse(asset)
    const mine = depreciations.filter((row) => row.assetId === String(asset._id))
    const planned = plannedMonths(asset, 12)
    const open = vendorLink && asset.vendorId ? vendorLink(asset.vendorId) : undefined
    const person = personLink && asset.custodian ? personLink(asset.custodian) : undefined
    const left = round2(Math.max((Number(asset.acquisitionCost) || 0) - (Number(asset.depreciated) || 0) - (Number(asset.residualValue) || 0), 0))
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
        ['Posted', asset.postedAt ? `${showDate(new Date(asset.postedAt).toISOString().slice(0, 10))}${asset.postedBy ? ` by ${asset.postedBy}` : ''}` : 'Not yet'],
        ['Method', `${methodLabel(asset.depreciationMethod)}${asset.depreciationMethod === 'straight-line' ? `, over ${asset.usefulLifeMonths} months` : asset.depreciationMethod === 'reducing-balance' ? `, ${asset.annualDepreciationRate}% a year` : ''}`],
        ['Residual value', money(asset.residualValue)],
        ['Paid when bought', round2(asset.paidAmount) > 0 ? `${money(asset.paidAmount)} from ${asset.paymentMethod || '-'}` : 'Nothing'],
        ['Paid since', round2(asset.paidLater) > 0 ? `${money(asset.paidLater)}${asset.lastPaid ? `, last on ${showDate(asset.lastPaid)}` : ''}` : '-'],
        ['Next depreciation', using ? (asset.nextDepreciationDate ? showDate(asset.nextDepreciationDate) : 'None, it is written down') : '-'],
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
                    {draft ? <Button variant='danger' className='ux-push' disabled={busy} onClick={onDelete}>Delete draft</Button> : <span className='ux-push' />}
                    {draft ? <Button disabled={busy} onClick={onEdit}>Change</Button> : <Button disabled={busy} onClick={onDownload}>Download PDF</Button>}
                    {using && may.post ? <Button disabled={busy} onClick={onDispose}>Dispose of it</Button> : null}
                    {using && may.depreciate && left > 0 ? <Button disabled={busy} onClick={onDepreciate}>Post depreciation</Button> : null}
                    {round2(asset.owed) > 0 && onPay ? <Button variant={draft ? 'secondary' : 'primary'} disabled={busy} onClick={onPay}>Pay the vendor</Button> : null}
                    {draft && may.post ? <Button variant='primary' disabled={busy} onClick={onPost}>{busy ? 'Posting...' : 'Post to the books'}</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {draft && !may.post ? <div className='ux-message'><Notice title='Waiting to be posted'>Someone who may post assets puts it in the books. Until then it can be changed or deleted.</Notice></div> : null}
            {asset.status === 'disposed' && disposal ? (
                <div className='ux-message'>
                    <Notice title={`Disposed of on ${showDate(disposal.postingDate)}, ${disposal.documentNo}`}>
                        {disposal.saleProceeds > 0 ? `Sold for ${money(disposal.saleProceeds)}${disposal.buyer ? ` to ${disposal.buyer}` : ''}, into ${disposal.paymentMethod}. ` : 'Retired with nothing received. '}
                        Its book value then was {money(disposal.carryingAmount)}, so it {disposal.gainLoss > 0 ? `made a gain of ${money(disposal.gainLoss)}` : disposal.gainLoss < 0 ? `made a loss of ${money(-disposal.gainLoss)}` : 'made no gain or loss'}.
                    </Notice>
                </div>
            ) : null}
            <div className='ux-stats ast-stats'>
                <Stat label='Cost' value={money(asset.acquisitionCost)} />
                <Stat label='Depreciated' value={money(asset.depreciated)} note={`${mine.length} month${mine.length === 1 ? '' : 's'} posted`} />
                <Stat label='Book value' value={money(asset.bookValue)} note={asset.status === 'disposed' ? 'Left the books' : draft ? 'Once posted' : `${money(left)} still to depreciate`} />
                <Stat label='Owed to vendor' value={money(asset.owed)} tone={round2(asset.owed) > 0 ? 'warn' : ''} note={asset.vendorId ? (round2(asset.owed) > 0 ? 'Not yet paid' : 'Nothing owed') : 'No vendor'} />
            </div>
            <dl className='ux-facts ast-facts'>
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>

            <h3 className='ast-heading'>Depreciation posted</h3>
            {mine.length ? (
                <div className='ux-card ast-scroll'>
                    <Paged rows={mine} label='months' size={12}>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Month</th><th>Reference</th><th>How</th><th className='is-number'>Amount</th></tr></thead>
                            <tbody>{shown.map((row) => <tr key={row._id}><td><span className='ux-date'>{showDate(row.postingDate)}</span></td><td><span className='ux-id'>{row.referenceNo}</span></td><td>{row.type === 'automatic' ? 'Worked out' : 'Entered by hand'}{row.notes ? `, ${row.notes}` : ''}</td><td className='is-number'>{money(row.amount)}</td></tr>)}</tbody>
                        </table>
                    )}</Paged>
                </div>
            ) : <Empty title='None yet'>{draft ? 'Depreciation starts the month after it is booked.' : using ? 'Post depreciation, or run it for every asset from the page.' : 'Nothing was posted before it left.'}</Empty>}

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
