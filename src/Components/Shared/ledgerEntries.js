import { useContext } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { GL_SOURCE_ROUTE_MAP, glSourceParams } from './glSource'
import { Empty, LoadFailed, Loading, Notice, Paged, SlideOver } from './ui/kit'
import { naira } from './modulePage'

/** The ledger entries behind one figure of a report. columns: [[heading, key]] of the amounts. */
const LedgerEntries = ({ title, subtitle, answer, failed, onRetry, columns, page, extra, onClose }) => {
    const { enabledModules } = useContext(ContextProvider)
    const open = (e) => {
        const text = e.documentNo || e.reference || 'Open it'
        const route = GL_SOURCE_ROUTE_MAP[e.source]
        if (route && (enabledModules || []).includes(route.slice(1))) return page.link(route.slice(1), glSourceParams({ source: e.source, sourceId: e.sourceId, postingDate: e.day }), text)
        // Entries with no page of their own open in the general ledger.
        return (enabledModules || []).includes('journals') && e.documentNo ? page.link('journals', { entry: e.documentNo, day: e.day }, text) : e.documentNo || e.reference || '-'
    }
    return (
        <SlideOver wide title={title} subtitle={subtitle} onClose={onClose}>
            {failed ? <LoadFailed onRetry={onRetry}>{failed}</LoadFailed> : !answer ? <Loading label='Loading the entries' rows={5} /> : (
                <>
                    {extra}
                    {answer.more ? <div className='mp-problem'><Notice tone='warn' title='Only the latest 1,000 are shown'>Choose shorter dates to see the rest.</Notice></div> : null}
                    {answer.entries.length ? (
                        <Paged rows={answer.entries} label='entries' size={25} resetKey={title}>{(shown) => (
                            <table className='ux-table'>
                                <thead><tr><th>Date</th><th>Document</th><th>What</th>{columns.map(([head]) => <th key={head} className='is-num'>{head}</th>)}</tr></thead>
                                <tbody>{shown.map((e) => <tr key={e.id}><td>{e.day}</td><td>{open(e)}</td><td>{e.notes || e.reference || '-'}</td>{columns.map(([head, key]) => <td key={head} className='is-num'>{e[key] ? naira(e[key]) : '-'}</td>)}</tr>)}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title='No ledger entries'>Nothing was posted here in these dates.</Empty>}
                </>
            )}
        </SlideOver>
    )
}

export default LedgerEntries
