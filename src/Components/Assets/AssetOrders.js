import { useMemo, useState } from 'react'
import { Button, Card, Empty, LoadFailed, Loading, Notice, Paged, SlideOver, Stat, TableRoom, Tag } from '../Shared/ui/kit'
import { EXPECTED_HELP, EXPECTED_LABEL } from '../Shared/expectedCosts'
import { CostLineWords } from '../Shared/costLines'
import { showDate } from '../Employees/employeeFields'
import { countOf, money, nameOf, stateOf } from './assetFields'
import { SHOW, inView, orderRow } from './orderFields'
import { InvoiceForm, PayBillDialog, PlaceDialog, ReasonDialog, ReceiveForm, RequestForm, UseDialog } from './AssetOrderForms'

const dayOf = (at) => (at ? showDate(new Date(at).toISOString().slice(0, 10)) : '-')

/**
 * Buying assets in steps: asked for, approved, ordered, received at the cost
 * expected, invoiced, paid and put into use. The server decides who may do
 * each (wageserver Assets/assetOrders.js); buttons follow what it allows.
 */
const AssetOrders = ({
    data, failed, onRetry, groups, vendors, employees, places, methods, minDate, who, me, admin, mayPost, mayPay, busy, problem, run, ask, query, show, onShow, openId, onOpen, asking, onAsk, onOpenAsset, onOpenRequest, requestOf, vendorLink, onAddVendor, budgetWarning,
}) => {
    const [chosen, setChosen] = useState(null) // the asset or bill a dialog is about
    const may = data?.may || {}
    const rows = useMemo(() => (data?.orders || []).map((order) => orderRow(order, data)), [data])
    if (failed && !data) return <LoadFailed onRetry={onRetry}>{failed}</LoadFailed>
    if (!data) return <Loading label='Loading the orders' rows={5} />
    const wanted = String(query || '').trim().toLowerCase()
    const shown = rows.filter((row) => inView(row, show) && (!wanted || [row.id, row.what, row.vendor, who(row.by), ...row.assets.map((asset) => `${asset.assetNo} ${asset.serialNo || ''}`), ...row.bills.map((bill) => `${bill.billNo} ${bill.vendorInvoiceNo || ''}`)].some((text) => String(text || '').toLowerCase().includes(wanted))))
    const open = openId ? rows.find((row) => row.key === String(openId)) : null
    const order = open?.order
    const start = (what, about = null) => { setChosen(about); onAsk(what) }
    const close = () => { setChosen(null); onAsk('') }
    const act = async (path, body, fallback) => { if (await run(`assets/orders/${path}`, body, fallback)) { close(); return true } return false }
    const mine = order && String(order.requestedBy).toLowerCase() === String(me).toLowerCase()
    const request = order?.status === 'requested' ? requestOf?.(order) : null
    const fromVendor = order ? (data.assets || []).filter((asset) => asset.vendorId === order.vendorId && asset.status !== 'returned' && Number(asset.notInvoiced?.cost) > 0).map((asset) => ({ ...asset, orderNo: data.orders.find((entry) => String(entry._id) === asset.orderId)?.orderNo || '' })).sort((a, b) => Number(b.orderId === open.key) - Number(a.orderId === open.key)) : []
    const openVendor = order?.vendorId ? vendorLink(order.vendorId) : undefined

    return (
        <>
            <div className='ux-toolbar'>
                <label className='ux-muted' htmlFor='ast-order-filter'>Show</label>
                <select id='ast-order-filter' className='ast-select' value={show} onChange={(event) => onShow(event.target.value)}>
                    {SHOW.map(([key, label]) => <option key={key} value={key}>{label} ({rows.filter((row) => inView(row, key)).length})</option>)}
                </select>
                <span className='ux-muted ux-push'>{countOf(shown.length, 'order', 'orders')}</span>
            </div>
            {shown.length ? (
                <Card flush>
                    <Paged rows={shown} label='orders' keepAs='orders' resetKey={`${query}|${show}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>ID</th><th>What</th><th>Vendor</th><th>Asked by</th><th>State</th><th className='is-number'>Price agreed</th><th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th><th>Invoice</th><th className='is-number'>Paid</th><th className='is-number'>Still owed</th></tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key} className={String(openId) === row.key ? 'is-selected' : undefined}>
                                    <td><button type='button' className='ux-row-button ux-id' onClick={() => onOpen(row.key)}>{row.id}</button></td>
                                    <td><button type='button' className='ux-row-button' onClick={() => onOpen(row.key)}>{row.what}</button></td>
                                    <td>{row.vendor || 'Not chosen yet'}</td>
                                    <td>{who(row.by)}<small className='ast-sub'>{dayOf(row.asked)}</small></td>
                                    <td><Tag tone={row.tone}>{row.stateLabel}</Tag>{row.idle.length ? <small className='ast-sub is-due'>{row.idle.length} not in use yet</small> : null}</td>
                                    <td className='is-number'>{money(row.total)}</td>
                                    <td className='is-number'>{row.expected ? money(row.expected) : '-'}</td>
                                    <td>{row.invoice}</td>
                                    <td className='is-number'>{row.paid ? money(row.paid) : '-'}</td>
                                    <td className='is-number'>{row.owed ? money(row.owed) : '-'}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title={rows.length ? 'No order here' : 'No orders yet'}>{rows.length ? <Button small onClick={() => onShow('all')}>Show all orders</Button> : 'Ask for an asset and it starts here: approved, ordered, received, invoiced, paid and put into use.'}</Empty>}

            {open && !['request', 'receive', 'invoice'].includes(asking) ? (
                <SlideOver
                    wide
                    className='ast-panel'
                    title={`Order ${order.orderNo}`}
                    subtitle={open.what}
                    onClose={() => { if (!busy) onOpen(null) }}
                    footer={(
                        <>
                            {['approved', 'ordered'].includes(order.status) && may.order ? <Button className='ux-push' variant='danger' disabled={busy} onClick={() => start('close')}>{open.came ? 'Close the rest' : 'Close order'}</Button> : <span className='ux-push' />}
                            {order.status === 'closed' && may.order ? <Button disabled={busy} onClick={() => act('close', { id: open.key, reopen: true }, 'The order could not be opened again.')}>Open again</Button> : null}
                            {request && onOpenRequest ? <Button onClick={() => onOpenRequest(String(request._id))}>Open the request</Button> : null}
                            {['turned down', 'withdrawn'].includes(order.status) && (mine || admin) ? <Button variant='primary' disabled={busy} onClick={() => start('request', order)}>Change and send again</Button> : null}
                            {['approved', 'ordered'].includes(order.status) && may.order ? <Button variant={order.status === 'approved' ? 'primary' : 'secondary'} disabled={busy} onClick={() => start('place')}>{order.status === 'approved' ? 'Order it' : 'Change order details'}</Button> : null}
                            {open.idle.length && mayPost ? <Button disabled={busy} onClick={() => start('use', open.idle)}>Put into use</Button> : null}
                            {open.waiting.length && may.invoice ? <Button variant={order.status === 'received' ? 'primary' : 'secondary'} disabled={busy} onClick={() => start('invoice')}>Record the invoice</Button> : null}
                            {order.status === 'ordered' && may.receive ? <Button variant='primary' disabled={busy} onClick={() => start('receive')}>Receive</Button> : null}
                        </>
                    )}
                >
                    {problem && !asking ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                    {order.status === 'turned down' ? <div className='ux-message'><Notice tone='warn' title='Turned down'>{order.decisionNote || 'No reason was given.'}</Notice></div> : null}
                    {order.status === 'closed' ? <div className='ux-message'><Notice title={`Closed by ${who(order.closedBy)}`}>{order.closedReason}</Notice></div> : null}
                    {order.overBudget?.length ? <div className='ux-message'><Notice tone='warn' title='Over a budget when it was asked for'>{order.overBudget.join(' ')}</Notice></div> : null}
                    {open.waiting.length && !may.invoice ? <div className='ux-message'><Notice title='Waiting for the invoice'>Someone who records invoices does this when it comes.</Notice></div> : null}
                    <div className='ux-stats ast-stats'>
                        <Stat label='Price agreed' value={money(open.total)} note={order.totals?.tax ? `${money(order.totals.tax)} of it is VAT` : undefined} />
                        <Stat label='Received' value={`${open.came} of ${open.wanted}`} />
                        <Stat label={EXPECTED_LABEL} value={open.expected ? money(open.expected) : '-'} note={open.expected ? 'Not invoiced yet' : open.invoice} />
                        <Stat label='Still owed' value={money(open.owed)} tone={open.owed ? 'warn' : ''} note={open.paid ? `${money(open.paid)} paid` : undefined} />
                    </div>
                    <dl className='ux-facts ast-facts'>
                        {[['ID', order.orderNo], ['State', <Tag tone={open.tone}>{open.stateLabel}</Tag>], ['Needed for', order.reason], ['Needed by', order.neededBy ? showDate(order.neededBy) : '-'],
                            ['Asked by', `${who(order.requestedBy)}, ${dayOf(order.requestedAt)}`], ['Approved by', order.approvedBy ? `${who(order.approvedBy)}, ${dayOf(order.approvedAt)}` : 'Not yet'],
                            ['Vendor', order.vendorId ? (openVendor ? <button type='button' className='ux-row-button' title='Open the vendor under Customers and Vendors' onClick={openVendor}>{nameOf(order.vendorName, order.vendorNo)}</button> : nameOf(order.vendorName, order.vendorNo)) : 'Not chosen yet'],
                            ['Ordered by', order.orderedBy ? `${who(order.orderedBy)}, ${dayOf(order.orderedAt)}` : 'Not yet'], ['Should arrive on', order.expectedOn ? showDate(order.expectedOn) : '-'], ['Vendor reference', order.vendorReference || '-'],
                        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                    </dl>

                    <h3 className='ast-heading'>What was asked for</h3>
                    <div className='ux-card'><TableRoom><table className='ux-table'>
                        <thead><tr><th>Asset</th><th>Group</th><th className='is-number'>Asked for</th><th className='is-number'>Received</th><th className='is-number'>Price for one</th></tr></thead>
                        <tbody>{order.lines.map((line) => <tr key={line.id}><td>{line.name}{line.description ? <small className='ast-sub'>{line.description}</small> : null}{line.costLines?.length ? <small className='ast-sub'><CostLineWords ids={line.costLines} /></small> : null}</td><td>{line.groupName || '-'}</td><td className='is-number'>{line.quantity}{line.oneRecord ? <small className='ast-sub'>As one record</small> : null}</td><td className='is-number'>{line.received || 0}</td><td className='is-number'>{money(line.unitPrice)}</td></tr>)}</tbody>
                    </table></TableRoom></div>

                    <h3 className='ast-heading'>Received</h3>
                    {open.assets.length ? (
                        <div className='ux-card ast-scroll'><Paged rows={open.assets} label='assets' size={10}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Asset</th><th>Received</th><th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th><th className='is-number'>Actual cost</th><th>State</th><th /></tr></thead>
                                <tbody>{page.map((asset) => {
                                    const waits = Number(asset.notInvoiced?.cost) > 0
                                    const state = stateOf(asset)
                                    return (
                                        <tr key={asset._id}>
                                            <td><button type='button' className='ux-row-button' title='Open the asset' onClick={() => onOpenAsset(asset._id)}>{nameOf(asset.name, asset.assetNo)}</button>{asset.serialNo || asset.units > 1 ? <small className='ast-sub'>{[asset.serialNo, asset.units > 1 ? `${asset.units} of them` : ''].filter(Boolean).join(', ')}</small> : null}</td>
                                            <td><span className='ux-date'>{showDate(asset.postingDate)}</span><small className='ast-sub'>{asset.receiptNo}, {who(asset.receivedBy)}</small></td>
                                            <td className='is-number'>{money(asset.receivedCost)}</td>
                                            <td className='is-number'>{asset.status === 'returned' ? '-' : waits ? 'Not invoiced' : money(asset.acquisitionCost)}{asset.billNo ? <small className='ast-sub'>{asset.billNo}</small> : null}</td>
                                            <td><Tag tone={state.tone}>{state.label}</Tag></td>
                                            <td>{asset.status === 'received' && mayPost ? <Button small disabled={busy} onClick={() => start('use', [asset])}>Put into use</Button> : null}{asset.status === 'received' && waits && may.receive ? <> <Button small disabled={busy} onClick={() => start('back', asset)}>Take receipt back</Button></> : null}</td>
                                        </tr>
                                    )
                                })}</tbody>
                            </table>
                        )}</Paged></div>
                    ) : <Empty title='Nothing has come in yet' />}

                    <h3 className='ast-heading'>Invoices and payments</h3>
                    {open.bills.length ? (
                        <div className='ux-card'><TableRoom><table className='ux-table'>
                            <thead><tr><th>Invoice</th><th>Date</th><th className='is-number'>Amount</th><th className='is-number'>VAT</th><th className='is-number'>Paid</th><th className='is-number'>Still owed</th><th /></tr></thead>
                            <tbody>{open.bills.map((bill) => (
                                <tr key={bill.billNo}>
                                    <td><span className='ux-id'>{bill.billNo}</span><small className='ast-sub'>{bill.status === 'cancelled' ? `Reversed: ${bill.cancelledReason || ''}` : `Theirs: ${bill.vendorInvoiceNo || '-'}`}</small></td>
                                    <td><span className='ux-date'>{showDate(bill.postingDate)}</span>{bill.dueDate ? <small className='ast-sub'>Due {showDate(bill.dueDate)}</small> : null}</td>
                                    <td className='is-number'>{money(bill.total)}</td><td className='is-number'>{bill.vat?.tax ? money(bill.vat.tax) : '-'}</td><td className='is-number'>{bill.paid ? money(bill.paid) : '-'}</td><td className='is-number'>{bill.owed ? money(bill.owed) : '-'}</td>
                                    <td>{bill.owed > 0 && mayPay ? <Button small disabled={busy} onClick={() => start('paybill', bill)}>Pay</Button> : null}{bill.status !== 'cancelled' && !bill.paid && may.invoice ? <> <Button small disabled={busy} onClick={() => start('unbill', bill)}>Reverse</Button></> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table></TableRoom></div>
                    ) : <Empty title='No invoice yet'>{open.came ? 'Nothing is owed until the vendor\'s invoice is recorded.' : 'It is recorded after something comes in.'}</Empty>}

                    <h3 className='ast-heading'>What was done</h3>
                    <ul className='ast-steps'>{(order.history || []).slice().reverse().map((step, at) => <li key={at}><strong>{step.action[0].toUpperCase() + step.action.slice(1)}</strong> by {who(step.by)}, {dayOf(step.at)}{step.note ? <small className='ast-sub'>{step.note}</small> : null}</li>)}</ul>
                </SlideOver>
            ) : null}

            {asking === 'request' ? <RequestForm start={chosen} groups={groups} vendors={vendors} places={places} busy={busy} problem={problem} budgetWarning={budgetWarning} onAddVendor={onAddVendor} onSave={(body) => act('request', body, 'The request could not be sent.')} onClose={close} /> : null}
            {asking === 'place' && order ? <PlaceDialog order={order} vendors={vendors} busy={busy} problem={problem} onAddVendor={onAddVendor} onSave={(body) => act('place', { id: open.key, ...body }, 'The order could not be placed.')} onClose={close} /> : null}
            {asking === 'receive' && order ? <ReceiveForm order={order} may={may} places={places} minDate={minDate} busy={busy} problem={problem} onSave={(body) => act('receive', body, 'The assets could not be received.')} onClose={close} /> : null}
            {asking === 'invoice' && order ? <InvoiceForm order={order} assets={fromVendor} ask={ask} minDate={minDate} busy={busy} problem={problem} onPost={(body) => act('invoice', body, 'The invoice could not be posted.')} onClose={close} /> : null}
            {asking === 'use' && chosen ? <UseDialog assets={chosen} employees={employees} places={places} minDate={minDate} busy={busy} problem={problem} onSave={(body) => act('startUse', body, 'It could not be put into use.')} onClose={close} /> : null}
            {asking === 'paybill' && chosen ? <PayBillDialog bill={chosen} methods={methods} minDate={minDate} busy={busy} problem={problem} onSave={async (payment) => { if (await run('business-partners/postVendorPayment', { payment }, 'The payment could not be recorded.')) close() }} onClose={close} /> : null}
            {asking === 'close' && order ? <ReasonDialog title={`Close ${order.orderNo}?`} label='Why the rest is not coming' button='Close it' busy={busy} problem={problem} onSave={(reason) => act('close', { id: open.key, reason }, 'The order could not be closed.')} onClose={close}>Nothing more will be received on it. What has come in already stays as it is. It can be opened again.</ReasonDialog> : null}
            {asking === 'back' && chosen ? <ReasonDialog title={`Take back the receipt of ${chosen.name} (${chosen.assetNo})?`} label='Why' button='Take it back' busy={busy} problem={problem} onSave={(reason) => act('takeBack', { assetId: chosen._id, reason }, 'The receipt could not be taken back.')} onClose={close}>Its entry is reversed and it leaves the register, kept on record. The order waits for it again.</ReasonDialog> : null}
            {asking === 'unbill' && chosen ? <ReasonDialog title={`Reverse invoice ${chosen.billNo}?`} label='Why' button='Reverse it' busy={busy} problem={problem} onSave={(reason) => act('reverseInvoice', { billNo: chosen.billNo, reason }, 'The invoice could not be reversed.')} onClose={close}>Nothing is owed on it any more, and its assets go back to the cost expected until another invoice is recorded.</ReasonDialog> : null}
        </>
    )
}

export default AssetOrders
