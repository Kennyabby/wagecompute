import { useContext } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import ContextProvider from '../../../Resources/ContextProvider'
import ApprovalCallout from './ApprovalCallout'
import './kit.css'

// The approval banner for the pages whose requests live in the Approvals
// collection and open one at a time (Sales, Accommodation, Attendance).
// Counts with approvalWaitsForMe, the same rule as the Approve button, and
// each button opens the oldest request of its kind through useOpenApproval,
// the way a notification does. Once it is decided the count drops and the
// next press opens the next one.
//
// groups: [{ key, sections: ['postsales'], one: 'sales day', many: 'sales days', open: 'Open the next sales day' }]
const WaitingApprovals = ({ module, moduleName, groups, inKit = false }) => {
    const { approvals, approvalWaitsForMe } = useContext(ContextProvider)
    const navigate = useNavigate()
    const { pathname, search } = useLocation()
    const waiting = (approvals || []).filter((item) => item?.module === module && approvalWaitsForMe?.(item))
    const items = groups.map((group) => {
        const mine = waiting
            .filter((item) => group.sections.includes(String(item.section || '').toLowerCase()))
            .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
        const first = mine[0]
        return {
            key: group.key,
            label: mine.length === 1 ? group.one : group.many,
            count: mine.length,
            open: group.open,
            onOpen: () => first && navigate(`${pathname}${search}`, { state: { openApproval: { module, section: first.section, createdAt: first.createdAt }, asked: Date.now() } }),
        }
    })
    if (!waiting.length) return null
    // The older pages are not inside the kit's .ux root, which the buttons' look needs.
    if (inKit) return <ApprovalCallout module={moduleName} items={items} />
    return <div className='ux ux-callout-wrap'><ApprovalCallout module={moduleName} items={items} /></div>
}

export default WaitingApprovals
