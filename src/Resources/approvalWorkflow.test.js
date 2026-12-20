import { approvalsLost, describeApprovalChanges } from './approvalWorkflow'

// The same cases as planPrune in wageserver UserModule/Approvals/approverPrune.js,
// which this mirrors for the warning shown before saving.
const modules = {
    sales: { finalLevel: 2, approverIds: { 'a@x': { rank: 1, sections: ['all'] }, 'b@x': { rank: 2, sections: ['postsales'] }, emailid: {} } },
    purchase: { finalLevel: 1, approverIds: { 'a@x': { rank: 1, sections: ['postpurchase'] } } },
}

test('an unticked approval permission takes only that section off', () => {
    const lost = approvalsLost(modules, 'A@x', { permissions: ['approve_postrentals', 'approve_postpurchase'], enableLogin: true })
    expect(lost.map((c) => [c.module, c.removed.join(), c.left.join(), c.whole, c.afterwards]))
        .toEqual([['sales', 'postsales,postaddsalesproduct,postrecovery', 'postrentals', false, 'ok']])
})

test('a deleted login leaves the workflow without its final rank', () => {
    expect(approvalsLost(modules, 'b@x', null).map((c) => [c.module, c.whole, c.afterwards])).toEqual([['sales', true, 'nofinal']])
})

test('a login turned off comes off everything', () => {
    expect(approvalsLost(modules, 'a@x', { permissions: ['all'], enableLogin: false }).map((c) => [c.module, c.whole, c.afterwards]))
        .toEqual([['sales', true, 'ok'], ['purchase', true, 'none']])
})

test('the owner and admins holding everything stay; a narrowed admin does not', () => {
    expect(approvalsLost(modules, 'a@x', { status: 'admin', permissions: ['all'] })).toEqual([])
    expect(approvalsLost(modules, 'a@x', { access: 'admin', permissions: [] })).toEqual([])
    expect(approvalsLost(modules, 'a@x', { status: 'admin', permissions: ['sales'] })).toHaveLength(2)
})

test('the change is put in words for the person making it', () => {
    const [line] = describeApprovalChanges(approvalsLost(modules, 'b@x', null), 'b@x')
    expect(line).toMatch(/b@x comes off the .* workflow \(rank 2: .*\)\. .* has nobody at its final rank now/)
})
