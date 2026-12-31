import { useContext, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, Field, Notice, TableRoom } from './ui/kit'
import { naira } from './modulePage'

// Spending that goes over a budget. The server refuses the save and says
// which budgets: one that warns can be saved again after reading it, one that
// blocks needs an approver to let more be spent first (Budgets, Requests).

const LOST = 'That did not go through. Check the connection and try again.'
const nameNo = (o) => `${o.budgetName} (${o.budgetNo})`

const Over = ({ over, block, forWhat, ask, onAgain, onClose }) => {
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    // Rows already asked for, so a second press after a lost answer asks only for the rest.
    const sent = useRef(new Map())
    const go = async () => {
        if (!block) { setBusy(true); onAgain({ budgetSeen: true }); return }
        setBusy(true); setProblem('')
        for (const [at, o] of over.entries()) {
            if (sent.current.has(at)) continue
            // eslint-disable-next-line no-await-in-loop
            const resp = await ask({ budgetId: o.budgetId, lineKey: o.lineKey, period: o.period, amount: o.over, reason: reason.trim(), forWhat })
            if (!resp?.ok) { setBusy(false); setProblem(resp?.mess || LOST); return }
            sent.current.set(at, resp)
        }
        const answers = [...sent.current.values()]
        if (answers.every((a) => a.approved)) onAgain({})
        else onClose(`Not saved yet. ${answers.map((a) => a.requestNo).join(' and ')} ${answers.length > 1 ? 'were' : 'was'} sent for approval. Save this again once ${answers.length > 1 ? 'they are' : 'it is'} approved.`)
    }
    return (
        <Dialog
            wide title={block ? 'Not enough left in the budget' : 'This goes over a budget'} onClose={() => { if (!busy) onClose('') }} onSubmit={go}
            footer={<><Button disabled={busy} onClick={() => onClose('')}>Go back</Button><Button type='submit' variant='primary' disabled={busy || (block && !reason.trim())}>{busy ? 'Sending...' : block ? 'Ask to go over' : 'Save anyway'}</Button></>}
        >
            {problem ? <Notice tone='bad' title='Not sent'><span role='alert'>{problem}</span></Notice> : null}
            <p>{block ? 'This budget stops spending past its amount. Ask for approval to spend more, or go back and change the amount.' : 'You can still save it. Whoever approves it is told.'}</p>
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Budget</th><th>Line</th><th>Period</th><th className='is-num'>Left</th><th className='is-num'>This adds</th><th className='is-num'>Over by</th></tr></thead>
                    <tbody>{over.map((o, i) => <tr key={i}><td>{nameNo(o)}</td><td>{o.lineName}</td><td>{o.periodName}</td><td className='is-num'>{naira(o.left)}</td><td className='is-num'>{naira(o.adds)}</td><td className='is-num'>{naira(o.over)}</td></tr>)}</tbody>
                </table>
            </TableRoom>
            {block ? <Field label='Why it is needed' hint='The approver reads this.'><textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : null}
        </Dialog>
    )
}

/**
 * guard(send, forWhat) runs a save. When the server answers with a budget it
 * goes over, the person decides, and guard answers with the outcome of that.
 * send(extra) makes the request, with `extra` put into what it saves.
 * Render `budgetDialog` on the page.
 */
const useBudgetCheck = () => {
    const { fetchServer, server } = useContext(ContextProvider)
    const [open, setOpen] = useState(null)
    const guard = async (send, forWhat = '') => {
        let resp = await send({})
        while (['BUDGET_WARNING', 'BUDGET_BLOCKED'].includes(resp?.code) && resp.over?.length) {
            const answer = resp
            // eslint-disable-next-line no-await-in-loop, no-loop-func
            const choice = await new Promise((resolve) => { setOpen({ over: answer.over, block: answer.code === 'BUDGET_BLOCKED', forWhat, resolve }) })
            setOpen(null)
            if (!choice.extra) return { ...resp, mess: choice.mess || 'Not saved. It goes over a budget.' }
            // eslint-disable-next-line no-await-in-loop
            resp = await send(choice.extra)
        }
        return resp
    }
    const budgetDialog = open ? (
        <Over
            over={open.over} block={open.block} forWhat={open.forWhat}
            ask={(body) => fetchServer('POST', body, 'budgets/allowances/ask', server)}
            onAgain={(extra) => open.resolve({ extra })} onClose={(mess) => open.resolve({ mess })}
        />
    ) : null
    return { guard, budgetDialog }
}

/** For the approver of a request that goes over a budget. `words` come from the server. */
export const OverBudget = ({ words }) => (words?.length ? (
    <div className='ux-message'><Notice tone='warn' title='This goes over a budget'>{words.map((w) => <p key={w}>{w}.</p>)}</Notice></div>
) : null)

export default useBudgetCheck
