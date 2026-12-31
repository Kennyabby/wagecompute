import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { fitsIndustry } from '../Shared/industryFit'
import { layoutOfCompany, leadWith } from '../Shared/industryLayout'
import { Button, Card, Empty, Field, Loading, Notice, Paged, SectionHead, Tag } from '../Shared/ui/kit'

// Which G/L accounts each part of the business posts to. The fields are
// data so every group is drawn the same way: [module key, title, help, fields].
const GROUPS = [
    ['orders', 'Orders', 'Default order posting', [['revenueAccount', 'Revenue Account'], ['receivableAccount', 'Receivable Account']]],
    ['inventory', 'Inventory and Costing', 'Stock movement links', [['inventoryAccount', 'Inventory Account'], ['payableAccount', 'Inventory Payable'], ['costOfSalesAccount', 'Cost of Sales'], ['adjustmentAccount', 'Adjustment Account'], ['workInProgressAccount', 'Production WIP'], ['productionVarianceAccount', 'Production Variance']]],
    ['purchase', 'Purchases', 'Default purchase links', [['directExpenseAccount', 'Default Purchase Account'], ['payableAccount', 'Purchase Payable']]],
    ['vendors', 'Vendors', 'AP subsidiary ledger links', [['payableAccount', 'Vendor Payable'], ['expenseAccount', 'Default Bill Expense']]],
    ['expenses', 'Expenses', 'Default expense liabilities', [['payableAccount', 'Expense Payable']]],
    ['sales', 'Sales and Recovery', 'Credit sales and employee debt', [['productRevenueAccount', 'Product Revenue'], ['serviceRevenueAccount', 'Service Revenue'], ['employeeReceivableAccount', 'Employee Receivable'], ['salaryPayableAccount', 'Salary Payable']]],
    ['corporateSales', 'Corporate Sales', 'Customer AR and invoice revenue', [['revenueAccount', 'Invoice Revenue'], ['receivableAccount', 'Customer Receivable']]],
    ['accommodations', 'Accommodation', 'Room revenue and receivables', [['revenueAccount', 'Default Revenue'], ['receivableAccount', 'Receivable Account']]],
    ['rentals', 'Rentals', 'Rental revenue and receivables', [['revenueAccount', 'Default Revenue'], ['receivableAccount', 'Receivable Account']]],
    ['payroll', 'Payroll', 'Attendance and salary flows', [['salaryExpenseAccount', 'Salary Expense'], ['salaryPayableAccount', 'Salary Payable'], ['employeeReceivableAccount', 'Employee Receivable']]],
    ['folios', 'Folios', 'What folio holders owe, and manual folio charges', [['receivableAccount', 'Folio Receivable'], ['revenueAccount', 'Manual Charge Revenue']], 'folios'],
    ['frontOffice', 'Front office', 'Room nights, the tax and service charge on them, deposits held before arrival, and cancellation and no-show fees', [['roomRevenueAccount', 'Room Revenue'], ['taxAccount', 'Tax on Rooms'], ['serviceChargeAccount', 'Service Charge'], ['depositAccount', 'Reservation Deposits'], ['feeAccount', 'Cancellation and No-show Fees']], 'front-office'],
    ['forecourt', 'Forecourt', 'Fuel gained or lost in the tanks, once its reconciliation is approved', [['varianceAccount', 'Wet Stock Variance']], 'forecourt'],
    ['returns', 'Returns, loyalty and vouchers', 'Refunds, what vouchers and points still owe, and the value of points given', [['refundAccount', 'Refunds'], ['voucherLiabilityAccount', 'Voucher Liability'], ['loyaltyAccount', 'Loyalty Points Given'], ['pointsLiabilityAccount', 'Loyalty Points Owed']], 'returns'],
    ['assets', 'Assets', 'Register, depreciation, and disposal links', [['fixedAssetAccount', 'Fixed Asset Account'], ['accumulatedDepreciationAccount', 'Accumulated Depreciation'], ['depreciationExpenseAccount', 'Depreciation Expense'], ['payableAccount', 'Asset Payable'], ['disposalGainAccount', 'Disposal Gain'], ['disposalLossAccount', 'Disposal Loss'], ['maintenanceAccount', 'Repairs and Maintenance, parts used']]],
    ['projects', 'Projects', 'What clients are billed for hours, milestones and fixed fees', [['revenueAccount', 'Project Revenue']], 'projects'],
    ['sites', 'Construction sites', 'Certificates, materials used, subcontracts and plant. Retention and advances sit with receivables and payables until they have accounts of their own', [['revenueAccount', 'Contract Revenue'], ['materialsAccount', 'Materials Used'], ['subcontractAccount', 'Subcontract Work'], ['plantHireAccount', 'Plant Charged to Sites'], ['plantRecoveryAccount', 'Plant Recovered'], ['retentionReceivableAccount', 'Retention Held by Clients'], ['retentionPayableAccount', 'Retention We Hold'], ['advanceReceivedAccount', 'Advances from Clients'], ['advancePaidAccount', 'Advances to Subcontractors']], 'sites'],
    ['grants', 'Grants', 'Money received that is not spent yet, grant income, and what is given to beneficiaries', [['deferredIncomeAccount', 'Deferred Income'], ['incomeAccount', 'Grant Income'], ['distributionAccount', 'Distributions']], 'grants'],
    ['fleet', 'Fleet', 'Haulage, fuel, costs on the road, and cash drivers carry', [['revenueAccount', 'Haulage Revenue'], ['fuelAccount', 'Fuel'], ['tripCostAccount', 'Trip Costs'], ['driverAdvanceAccount', 'Cash with Drivers']], 'fleet'],
    ['making', 'Work orders and farm cycles', 'Labour and overhead put into goods come off these, because payroll and expenses posted them already', [['labourAccount', 'Labour Put into Goods'], ['overheadAccount', 'Overhead Put into Goods']], ['manufacturing', 'farm']],
    ['farm', 'Farm', 'Animals that died and were written off', [['lossAccount', 'Livestock Losses']], 'farm'],
    ['school', 'School', 'What guardians and sponsors are billed for', [['feesAccount', 'School Fees']], 'school'],
    ['clinic', 'Clinic', 'What patients and schemes are billed for, the cost of drugs and consumables, and claims a scheme refused', [['servicesAccount', 'Clinic Services'], ['drugsAccount', 'Drug Sales'], ['bedsAccount', 'Bed Charges'], ['drugsCostAccount', 'Cost of Drugs'], ['consumablesAccount', 'Consumables Used'], ['refusedAccount', 'Refused Claims']], 'clinic'],
]

// One row per payment method, sales point, category, room or space.
const LISTS = [
    ['Payment Methods G/L Links', 'paymentMethods', null, 'accountCode'],
    ['Sales Points', 'sales', 'salesPointMappings', 'revenueAccount'],
    ['Purchase Categories', 'purchase', 'categoryMappings', 'accountCode'],
    ['Expense Categories', 'expenses', 'categoryMappings', 'accountCode'],
    ['Accommodation Rooms', 'accommodations', 'roomMappings', 'revenueAccount'],
    ['Rental Spaces', 'rentals', 'spaceMappings', 'revenueAccount'],
]

// Modules whose links go by another name here.
const LINKS_OF = { 'front-office': ['frontOffice'], pos: ['orders'], delivery: ['orders'], sales: ['corporateSales', 'sales'], 'business-partners': ['corporateSales', 'vendors'], manufacturing: ['making'], farm: ['farm', 'making'], purchase: ['purchase', 'vendors'] }

export const AccountOptions = ({ accounts }) => (
    <>
        <option value=''>Select G/L account</option>
        {accounts.map((account) => (
            <option key={account['g/l code']} value={account['g/l code']}>{`${account['g/l code']} - ${account.name}`}</option>
        ))}
    </>
)

const Missing = ({ count }) => (count ? <Tag tone='warn'>{count} not linked</Tag> : null)

const PAGE = 20

const LinkList = ({ title, rows, field, accounts, onChange }) => {
    const [show, setShow] = useState(null)
    const missing = rows.filter((row) => !row[field]).length
    // Takes you to each unlinked row in turn, since it may be pages away.
    const next = () => {
        const after = rows.findIndex((row, index) => !row[field] && index > (show?.index ?? -1))
        setShow({ index: after >= 0 ? after : rows.findIndex((row) => !row[field]) })
    }
    return (
        <Card
            className='settings-gap'
            title={title}
            description={`${rows.length} item${rows.length === 1 ? '' : 's'}`}
            actions={<><Missing count={missing} />{missing && rows.length > PAGE ? <Button small onClick={next}>Find next not linked</Button> : null}</>}
            flush
        >
            {rows.length ? (
                <Paged rows={rows} label={title} size={PAGE} show={show}>{(shown, start) => (
                    <div className='settings-link-rows'>
                        {shown.map((row, at) => (
                            <div className={`settings-link-row${show?.index === start + at && !row[field] ? ' is-wanted' : ''}`} key={`${title}-${row.key}-${start + at}`}>
                                <span>{row.label || row.key}</span>
                                <select
                                    className='ux-input'
                                    aria-label={`G/L account for ${row.label || row.key}`}
                                    value={row[field] || ''}
                                    onChange={(event) => onChange(start + at, event.target.value)}
                                >
                                    <AccountOptions accounts={accounts} />
                                </select>
                            </div>
                        ))}
                    </div>
                )}</Paged>
            ) : <Empty>Nothing to link here yet.</Empty>}
        </Card>
    )
}

const AccountingLinks = ({ mappings, accounts, loading, saving, onRefresh, onSave, onField, onListField, onPaymentMethod }) => {
    // A group tied to a module (the fifth item) shows only where the
    // workspace has that module.
    const { enabledModules, centralCompany } = useContext(ContextProvider)
    const fit = fitsIndustry(centralCompany, enabledModules)
    const nav = layoutOfCompany(centralCompany)?.nav || []
    // The industry's own links come first.
    const order = leadWith(GROUPS.map(([key]) => key), nav.flatMap((key) => LINKS_OF[key] || [key]))
    const groups = order.map((key) => GROUPS.find((group) => group[0] === key)).filter(([, , , , module]) => !module || [].concat(module).some((key) => (enabledModules || []).includes(key)))
        // A link still missing is shown wherever it is, so it can be fixed.
        .filter(([key, , , fields]) => fit.part(`link:${key}`) || (!!mappings && fields.some(([field]) => !mappings.modules?.[key]?.[field])))
    const modules = mappings?.modules || {}
    return (
        <>
            <SectionHead
                sticky
                title='Accounting Links'
                description='Link each operational area to the G/L accounts it should affect. These links stay separate from the payment-method account number field and are preserved during COA re-initialization unless you change them.'
                actions={(
                    <>
                        <Button onClick={onRefresh} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh Links'}</Button>
                        <Button variant='primary' onClick={onSave} disabled={saving || loading}>{saving ? 'Saving...' : 'Save Links'}</Button>
                    </>
                )}
            />
            <Notice tone='plain' title='How this works'>
                Operational modules post source documents only. The backend accounting engine reads those source documents, combines them with manual journals and closings, then produces COA balances, Trial Balance, Balance Sheet, Profit & Loss, and ledger drill-downs.
            </Notice>
            {loading && !mappings ? (
                <Card className='settings-gap'><Loading label='Loading accounting links' rows={6} /></Card>
            ) : (
                <>
                    {groups.map(([key, title, help, fields]) => (
                        <Card
                            key={key}
                            className='settings-gap'
                            title={title}
                            description={help}
                            actions={<Missing count={fields.filter(([field]) => !modules[key]?.[field]).length} />}
                        >
                            <div className='ux-grid'>
                                {fields.map(([field, label]) => (
                                    <Field key={field} label={label}>
                                        <select value={modules[key]?.[field] || ''} onChange={(event) => onField(key, field, event.target.value)}>
                                            <AccountOptions accounts={accounts} />
                                        </select>
                                    </Field>
                                ))}
                            </div>
                        </Card>
                    ))}
                    {LISTS.map(([title, module, list, field]) => {
                        const rows = (list ? modules[module]?.[list] : modules[module]) || []
                        if (list && !fit.part(`link:${module}`) && rows.every((row) => row[field])) return null
                        return (
                            <LinkList
                                key={title}
                                title={title}
                                rows={rows}
                                field={field}
                                accounts={accounts}
                                onChange={(index, value) => (list ? onListField(module, list, index, field, value) : onPaymentMethod(index, value))}
                            />
                        )
                    })}
                </>
            )}
        </>
    )
}

export default AccountingLinks
