import { useState } from 'react'
import { Button, Empty, Notice, Paged, SlideOver } from '../Shared/ui/kit'
import { countOf, money, roomLabel } from './stayFields'

/**
 * The stays in the dates chosen on the page. With a guest chosen, each of
 * their bookings; otherwise one line a guest with the nights in each room,
 * as the report has always been laid out.
 */
const StayReport = ({ summary, oneGuest, rooms, fromDate, toDate, onDownload, onClose, getDate }) => {
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const keys = Object.keys(rooms || {})
    const sum = (key) => summary.reduce((total, row) => total + Number(row[key] || 0), 0)
    const download = async () => {
        setBusy(true)
        setProblem('')
        try { await onDownload() } catch (error) { setProblem('The PDF could not be made. Please try again.') }
        setBusy(false)
    }
    return (
        <SlideOver
            wide
            className='stay-panel stay-report'
            title={oneGuest ? `Stays of ${oneGuest.fullName} (${oneGuest.i_d})` : 'Accommodation report'}
            subtitle={`${getDate(fromDate)} to ${getDate(toDate)}, ${oneGuest ? countOf(summary.length, 'booking', 'bookings') : countOf(summary.length, 'guest', 'guests')}`}
            onClose={onClose}
            footer={<><span className='ux-push' /><Button onClick={onClose}>Close</Button><Button variant='primary' disabled={busy || !summary.length} onClick={download}>{busy ? 'Making the PDF...' : 'Download PDF'}</Button></>}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not downloaded'>{problem}</Notice></div> : null}
            <div className='ux-stats stay-stats'>
                <div className='stay-sum'><span>Nights</span><strong>{sum('nights')}</strong></div>
                <div className='stay-sum'><span>Charged</span><strong>{money(sum('amount'))}</strong></div>
                <div className='stay-sum'><span>Paid</span><strong>{money(sum('paid'))}</strong></div>
                <div className='stay-sum is-total'><span>Owed</span><strong>{money(sum('amount') - sum('paid'))}</strong></div>
            </div>
            {!summary.length ? <Empty title='No stays in these dates'>Choose other dates on the Bookings tab.</Empty> : (
                <div className='ux-card stay-scroll'>
                    <Paged rows={summary} label={oneGuest ? 'bookings' : 'guests'} size={20}>{(shown) => (oneGuest ? (
                        <table className='ux-table'>
                            <thead><tr><th>Posted</th><th>Booking</th><th>Room</th><th className='is-number'>Nights</th><th className='is-number'>Amount</th><th className='is-number'>Paid</th><th>Paid into, receipt</th><th>Booked by</th></tr></thead>
                            <tbody>{shown.map((row) => (
                                <tr key={row.key}>
                                    <td data-label='Posted'><span className='ux-date'>{getDate(row.posted)}</span></td>
                                    <td data-label='Booking'>{row.id}</td>
                                    <td data-label='Room'>{row.room}</td>
                                    <td data-label='Nights' className='is-number'>{row.nights}</td>
                                    <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                    <td data-label='Paid' className='is-number'>{money(row.paid)}</td>
                                    <td data-label='Paid into, receipt'>{row.payment}</td>
                                    <td data-label='Booked by'>{row.by}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    ) : (
                        <table className='ux-table'>
                            <thead><tr><th>Guest</th><th>Phone</th>{keys.map((key) => <th key={key} className='is-number'>{roomLabel(key)}</th>)}<th className='is-number'>Nights</th><th className='is-number'>Amount</th><th className='is-number'>Paid</th><th className='is-number'>Owed</th></tr></thead>
                            <tbody>{shown.map((row) => (
                                <tr key={row.key}>
                                    <td data-label='Guest'>{row.guest}</td>
                                    <td data-label='Phone'>{row.phone || '-'}</td>
                                    {keys.map((key) => <td key={key} data-label={roomLabel(key)} className='is-number'>{row.byRoom[key] || 0}</td>)}
                                    <td data-label='Nights' className='is-number'>{row.nights}</td>
                                    <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                    <td data-label='Paid' className='is-number'>{money(row.paid)}</td>
                                    <td data-label='Owed' className='is-number'>{money(row.amount - row.paid)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    ))}</Paged>
                </div>
            )}
        </SlideOver>
    )
}

export default StayReport
