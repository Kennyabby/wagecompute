import { Tabs } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { Offsite } from './HrmAttendance'
import HrmLeave from './HrmLeave'
import HrmLoans from './HrmLoans'
import { askedView, hasRole, holds } from './hrmShared'

// One page for what is waiting on the signed-in person (plan 7.4, /hrm/approvals).
// Each part is the same screen the Leave, Loans and Attendance tabs show, so a
// decision made here is the one made there, under the same server checks.
// Offsite clock-outs have no approval step: the holder of offsite_adjustment
// records them, so that part lists and records them, and turns down nothing.

const decidesLeave = (me) => holds(me, 'leave_approval')
const decidesLoans = (me) => !!me && (me.superAdmin || hasRole(me, 'store_manager', 'finance_manager'))
const recordsOffsite = (me) => holds(me, 'offsite_adjustment')

export const seesApprovals = (me) => decidesLeave(me) || decidesLoans(me) || recordsOffsite(me)

const HrmApprovals = ({ me, ask, say, paymentMethods = [] }) => {
    const parts = [
        ...(decidesLeave(me) ? [{ key: 'leave', label: 'Leave' }] : []),
        ...(decidesLoans(me) ? [{ key: 'loans', label: 'Loans' }] : []),
        ...(recordsOffsite(me) ? [{ key: 'offsite', label: 'Offsite clock-outs' }] : []),
    ]
    const [kept, setPart] = useKept('approvals.part', askedView('approvals', parts, parts[0]?.key || ''))
    const current = parts.some((item) => item.key === kept) ? kept : parts[0]?.key
    const props = { me, ask, say }
    return (
        <>
            {parts.length > 1 ? <Tabs label='Approvals' items={parts} value={current} onChange={setPart} /> : null}
            {current === 'leave' ? <HrmLeave {...props} only='queue' />
                : current === 'loans' ? <HrmLoans {...props} paymentMethods={paymentMethods} only='queue' />
                    : <Offsite {...props} />}
        </>
    )
}

export default HrmApprovals
