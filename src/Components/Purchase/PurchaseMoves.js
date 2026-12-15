import { useEffect, useState } from 'react'
import { Button, Empty, LoadFailed, Loading, SlideOver, Tag } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { figure, inUnit, money } from './purchaseFields'

// Kinds that bring stock in, and those that take it out. A variance or an
// unnamed kind goes by the sign of its own quantity.
const toneOf = (move) => (move.qty > 0 ? 'good' : move.qty < 0 ? 'warn' : '')

const Ledger = ({ ledger }) => {
    if (!ledger.entries.length) {
        return <p className='ux-note'>It makes no ledger entry: it carries no cost, so nothing changes in the accounts.</p>
    }
    return (
        <>
            <p className='ux-note'>
                {ledger.posted
                    ? `Posted to the ledger as ${ledger.entries.map((entry) => entry.documentNo || 'an entry').join(', ')}${ledger.entries.some((entry) => entry.reversed) ? ', since reversed' : ''}.`
                    : 'Not in the ledger yet. When the accounts are posted (Journals, post from records), it goes in like this:'}
            </p>
            {ledger.entries.map((entry, index) => (
                <table className='ux-table pur-ledger' key={`${entry.documentNo}-${index}`}>
                    <thead><tr><th>Account</th><th className='is-number'>Debit</th><th className='is-number'>Credit</th></tr></thead>
                    <tbody>
                        {entry.lines.map((line, at) => (
                            <tr key={`${line.accountCode}-${at}`}>
                                <td data-label='Account'>{line.accountName || 'Account'} <span className='pur-sub'>{line.accountCode}</span></td>
                                <td data-label='Debit' className='is-number'>{line.debit ? money(line.debit) : '-'}</td>
                                <td data-label='Credit' className='is-number'>{line.credit ? money(line.credit) : '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            ))}
        </>
    )
}

const Charges = ({ charges }) => (
    <table className='ux-table pur-ledger'>
        <thead><tr><th>Charged to</th><th className='is-number'>Charged</th><th className='is-number'>Paid back</th><th className='is-number'>Still owed</th></tr></thead>
        <tbody>
            {charges.map((charge, index) => (
                <tr key={`${charge.person}-${index}`}>
                    <td data-label='Charged to'>{charge.person}</td>
                    <td data-label='Charged' className='is-number'>{money(charge.charged)}</td>
                    <td data-label='Paid back' className='is-number'>{money(charge.recovered)}</td>
                    <td data-label='Still owed' className='is-number'>{charge.done ? <Tag tone='good'>Settled</Tag> : money(charge.owed)}</td>
                </tr>
            ))}
        </tbody>
    </table>
)

/**
 * The stock changes of one product since a purchase came in, other than
 * sales: transfers, adjustments, counts, damage, production and reversals,
 * each with who made it, the ledger entries it made, and how it is settled.
 */
const PurchaseMoves = ({ line, uoms, loadMoves, receivedOn, onClose }) => {
    const [result, setResult] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => {
        setFailed('')
        try { setResult(await loadMoves(line.productId)) } catch (error) { setFailed(error.message || 'The stock changes could not be loaded. Check the connection and try again.') }
    }
    useEffect(() => { load() }, [line.productId]) // eslint-disable-line react-hooks/exhaustive-deps

    const unit = (qty) => inUnit(qty, line.purchaseUom, uoms)
    const period = `From its receipt${receivedOn ? ` on ${showDate(receivedOn)}` : ''} ${line.next ? `until ${line.next.documentNo || 'the next purchase'} came in${line.next.date ? ` on ${showDate(line.next.date)}` : ''}` : 'until now'}`
    const added = (result?.moves || []).filter((move) => move.qty > 0).reduce((sum, move) => sum + move.qty, 0)
    const taken = (result?.moves || []).filter((move) => move.qty < 0).reduce((sum, move) => sum + move.qty, 0)

    return (
        <SlideOver
            title={`Other stock changes, ${line.name || line.productId}`}
            subtitle={period}
            wide
            className='pur-moves'
            onClose={onClose}
            footer={<Button onClick={onClose}>Close</Button>}
        >
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !result ? <Loading label='Loading the stock changes' rows={4} /> : !result.moves.length ? (
                <Empty title='No other stock changes'>Only sales moved this product in that time.</Empty>
            ) : (
                <>
                    <div className='pur-moves-sum'>
                        <span><b>{unit(added)}</b> added</span>
                        <span><b>{unit(Math.abs(taken))}</b> taken out</span>
                        <span><b>{unit(added + taken)}</b> in all</span>
                    </div>
                    {(line.otherKinds || []).length ? (
                        <div className='pur-tags pur-kinds'>
                            {line.otherKinds.map((kind) => <Tag key={kind.kind} tone={kind.qty > 0 ? 'good' : kind.qty < 0 ? 'warn' : ''}>{kind.label}: {kind.qty > 0 ? '+' : ''}{figure(kind.qty)} ({kind.count})</Tag>)}
                        </div>
                    ) : null}
                    {result.capped ? <p className='ux-note'>Only the first 2,000 changes are listed.</p> : null}
                    <ol className='pur-moves-list'>
                        {result.moves.map((move) => (
                            <li key={move.id} className='ux-card'>
                                <div className='pur-move-head'>
                                    <Tag tone={toneOf(move)}>{move.label}</Tag>
                                    <b className='pur-move-qty'>{move.qty > 0 ? '+' : ''}{unit(move.qty)}</b>
                                    {move.cost ? <span className='pur-sub'>at cost {money(move.cost)}</span> : null}
                                </div>
                                <dl className='pur-facts'>
                                    <div><dt>Date</dt><dd>{showDate(move.date) || '-'}</dd></div>
                                    <div><dt>Location</dt><dd>{move.location || '-'}{move.from ? `, from ${move.from}` : ''}{move.to ? `, to ${move.to}` : ''}</dd></div>
                                    <div><dt>Done by</dt><dd>{move.by || 'Not recorded'}</dd></div>
                                    <div><dt>Reference</dt><dd>{[move.reference, move.documentNo].filter(Boolean).join(', ') || '-'}</dd></div>
                                    {move.countDate ? <div><dt>Stock count of</dt><dd>{showDate(move.countDate)}</dd></div> : null}
                                    {move.otherLeg ? <div><dt>Other half</dt><dd>{`${move.otherLeg.qty > 0 ? '+' : ''}${unit(move.otherLeg.qty)} at ${move.otherLeg.location || 'another location'}`}</dd></div> : null}
                                    {move.notes ? <div className='is-wide'><dt>Notes</dt><dd>{move.notes}</dd></div> : null}
                                </dl>
                                <h4 className='pur-move-part'>How it happened</h4>
                                <p>{move.how}</p>
                                <h4 className='pur-move-part'>In the accounts</h4>
                                <Ledger ledger={move.ledger} />
                                <h4 className='pur-move-part'>How it is settled</h4>
                                <p>{move.settles}</p>
                                {move.charges.length ? <Charges charges={move.charges} /> : null}
                            </li>
                        ))}
                    </ol>
                </>
            )}
        </SlideOver>
    )
}

export default PurchaseMoves
