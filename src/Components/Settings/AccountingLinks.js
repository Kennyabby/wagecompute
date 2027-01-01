import { Fragment, useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { fitsIndustry } from '../Shared/industryFit'
import { useStaffDebt } from '../Shared/staffDebt'
import { layoutOfCompany, leadWith } from '../Shared/industryLayout'
import { Button, Card, Empty, Field, Loading, Notice, Paged, SectionHead, Tag } from '../Shared/ui/kit'

// Which G/L accounts each part of the business posts to. The fields are
// data so every group is drawn the same way: [module key, title, help, fields].
const GROUPS = [
    ['orders', 'Orders', 'Where till sales go unless their product, category or sales point has its own account (further down)', [['revenueAccount', 'Revenue Account'], ['receivableAccount', 'Receivable Account']]],
    ['inventory', 'Inventory and Costing', 'Stock movement links', [['inventoryAccount', 'Inventory Account'], ['payableAccount', 'Inventory Payable'], ['costOfSalesAccount', 'Cost of Sales'], ['adjustmentAccount', 'Adjustment Account'], ['workInProgressAccount', 'Production WIP'], ['productionVarianceAccount', 'Production Variance']]],
    ['purchase', 'Purchases', 'Default purchase links', [['directExpenseAccount', 'Default Purchase Account'], ['payableAccount', 'Purchase Payable']]],
    ['vendors', 'Vendors', 'AP subsidiary ledger links', [['payableAccount', 'Vendor Payable'], ['expenseAccount', 'Default Bill Expense']]],
    ['expenses', 'Expenses', 'Default expense liabilities', [['payableAccount', 'Expense Payable']]],
    ['sales', 'Sales and Recovery', 'Credit sales and employee debt', [['productRevenueAccount', 'Product Revenue'], ['serviceRevenueAccount', 'Service Revenue'], ['employeeReceivableAccount', 'Employee Receivable'], ['salaryPayableAccount', 'Salary Payable']]],
    ['corporateSales', 'Corporate Sales', 'Customer AR and invoice revenue', [['revenueAccount', 'Invoice Revenue'], ['receivableAccount', 'Customer Receivable']]],
    ['shortages', 'Shortages', 'Where a till or a stock count that comes up short is posted while staff debt is off (Settings, Staff debt)', [['defaultAccount', 'Default Account']]],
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
    ['Revenue by Product Category', 'sales', 'categoryMappings', 'revenueAccount', 'Give a category an income account of its own, such as one you added to the Chart of Accounts. Till sales, invoices, recurring bills and refunds follow it. Leave it on the usual account otherwise.'],
    ['Revenue by Sales Point', 'sales', 'salesPointMappings', 'revenueAccount'],
    ['Purchase Categories', 'purchase', 'categoryMappings', 'accountCode'],
    ['Expense Categories', 'expenses', 'categoryMappings', 'accountCode'],
    ['Accommodation Rooms', 'accommodations', 'roomMappings', 'revenueAccount'],
    ['Rental Spaces', 'rentals', 'spaceMappings', 'revenueAccount'],
]

// Modules whose links go by another name here.
const LINKS_OF = { 'front-office': ['frontOffice'], pos: ['orders'], delivery: ['orders'], sales: ['corporateSales', 'sales'], 'business-partners': ['corporateSales', 'vendors'], manufacturing: ['making'], farm: ['farm', 'making'], purchase: ['purchase', 'vendors'] }

// Accounts that hold what staff owe. They stay linked, but are not offered
// where staff are not charged.
const STAFF_FIELDS = ['employeeReceivableAccount']
const MOST_ACCOUNTS = 20

export const AccountOptions = ({ accounts, none = 'Select G/L account' }) => (
    <>
        <option value=''>{none}</option>
        {accounts.map((account) => (
            <option key={account['g/l code']} value={account['g/l code']}>{`${account['g/l code']} - ${account.name}`}</option>
        ))}
    </>
)

const Missing = ({ count }) => (count ? <Tag tone='warn'>{count} not linked</Tag> : null)

const PAGE = 20

// help: set on a list where nothing has to be linked.
const LinkList = ({ title, rows, field, accounts, help, onChange }) => {
    const [show, setShow] = useState(null)
    const missing = help ? 0 : rows.filter((row) => !row[field]).length
    // Takes you to each unlinked row in turn, since it may be pages away.
    const next = () => {
        const after = rows.findIndex((row, index) => !row[field] && index > (show?.index ?? -1))
        setShow({ index: after >= 0 ? after : rows.findIndex((row) => !row[field]) })
    }
    return (
        <Card
            className='settings-gap'
            title={title}
            description={help || `${rows.length} item${rows.length === 1 ? '' : 's'}`}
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
                                    <AccountOptions accounts={accounts} none={help ? 'Usual account' : undefined} />
                                </select>
                            </div>
                        ))}
                    </div>
                )}</Paged>
            ) : <Empty>Nothing to link here yet.</Empty>}
        </Card>
    )
}

// The other accounts offered beside the default when something is short.
const ShortageChoices = ({ codes, accounts, onChange }) => (
    <div className='settings-gap'>
        <h4 className='ux-section'>Other accounts to choose from</h4>
        <p className='ux-note'>Offered with the default account when a session is ended and on a stock count. Staff see the account names only.</p>
        {codes.map((code, index) => (
            <div className='settings-link-row' key={index}>
                <select className='ux-input' aria-label={`Shortage account ${index + 1}`} value={code || ''} onChange={(event) => onChange(codes.map((held, at) => (at === index ? Number(event.target.value) || '' : held)))}>
                    <AccountOptions accounts={accounts} />
                </select>
                <Button small onClick={() => onChange(codes.filter((held, at) => at !== index))}>Remove</Button>
            </div>
        ))}
        {codes.length < MOST_ACCOUNTS ? <Button small onClick={() => onChange([...codes, ''])}>Add an account</Button> : null}
    </div>
)

// Products whose income goes to an account of their own. They come before the
// category's account.
const ProductAccounts = ({ rows, accounts, products, onChange }) => {
    const listed = new Set(rows.map((row) => row.key))
    const change = (index, part) => onChange(rows.map((row, at) => (at === index ? { ...row, ...part } : row)))
    return (
        <Card
            className='settings-gap'
            title='Revenue by Product or Service'
            description='For a product, service or room that needs its own income account. It comes before the account of its category.'
            actions={<Button small onClick={() => onChange([...rows, { key: '', label: '', revenueAccount: '' }])}>Add a product</Button>}
            flush
        >
            {rows.length ? (
                <div className='settings-link-rows'>
                    {rows.map((row, index) => (
                        <div className='settings-link-row has-remove' key={index}>
                            <select
                                className='ux-input'
                                aria-label={`Product ${index + 1}`}
                                value={row.key}
                                onChange={(event) => change(index, { key: event.target.value, label: products.find((product) => product.i_d === event.target.value)?.name || '' })}
                            >
                                <option value=''>Choose a product</option>
                                {row.key && !products.some((product) => product.i_d === row.key) ? <option value={row.key}>{row.label || row.key}</option> : null}
                                {products.filter((product) => product.i_d === row.key || !listed.has(product.i_d)).map((product) => <option key={product.i_d} value={product.i_d}>{`${product.name} (${product.i_d})`}</option>)}
                            </select>
                            <select className='ux-input' aria-label={`Income account for ${row.label || `product ${index + 1}`}`} value={row.revenueAccount || ''} onChange={(event) => change(index, { revenueAccount: event.target.value })}>
                                <AccountOptions accounts={accounts} />
                            </select>
                            <Button small onClick={() => onChange(rows.filter((held, at) => at !== index))}>Remove</Button>
                        </div>
                    ))}
                </div>
            ) : <Empty>Every product follows its category or the usual account.</Empty>}
        </Card>
    )
}

const AccountingLinks = ({ mappings, accounts, loading, saving, onRefresh, onSave, onField, onListField, onPaymentMethod }) => {
    // A group tied to a module (the fifth item) shows only where the
    // workspace has that module.
    const { enabledModules, centralCompany, products, getProducts, company, settings } = useContext(ContextProvider)
    const fit = fitsIndustry(centralCompany, enabledModules)
    const staffDebt = useStaffDebt()
    const sells = fit.part('link:sales') || fit.part('link:corporateSales')
    useEffect(() => {
        if (company && !products?.length) getProducts?.(company)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])
    const income = accounts.filter((account) => /^(revenue|income)$/i.test(String(account.category || account.sectionName || '')))
    const nav = layoutOfCompany(centralCompany)?.nav || []
    // The industry's own links come first.
    const order = leadWith(GROUPS.map(([key]) => key), nav.flatMap((key) => LINKS_OF[key] || [key]))
    const groups = order.map((key) => GROUPS.find((group) => group[0] === key)).filter(([, , , , module]) => !module || [].concat(module).some((key) => (enabledModules || []).includes(key)))
        // A link still missing is shown wherever it is, so it can be fixed.
        .map(([key, title, help, fields, module]) => (staffDebt.on ? [key, title, help, fields, module]
            : [key, key === 'sales' ? 'Sales' : title, key === 'sales' ? 'Credit sales' : help, fields.filter(([field]) => !STAFF_FIELDS.includes(field)), module]))
        .filter(([key, , , fields]) => fit.part(`link:${key}`) || (!!mappings && fields.some(([field]) => !mappings.modules?.[key]?.[field])))
    const modules = mappings?.modules || {}
    const productRows = modules.sales?.productMappings || []
    // Every workspace is given a few sales points and an All category. One with
    // an industry is shown only the places it sells from, unless a line was
    // moved off its usual account.
    const places = new Set(((settings || []).find((entry) => entry?.name === 'warehouses')?.warehouses || []).map((place) => String(place?.name || '').toLowerCase()))
    const notOurs = (list, row) => fit.chosen && ((list === 'salesPointMappings' && !places.has(String(row.key).toLowerCase()) && [41010, 41020].includes(Number(row.revenueAccount)))
        || (list === 'categoryMappings' && 'revenueAccount' in row && String(row.key).toLowerCase() === 'all' && !row.revenueAccount))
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
                            {key === 'shortages' ? <ShortageChoices codes={modules.shortages?.accounts || []} accounts={accounts} onChange={(codes) => onField('shortages', 'accounts', codes)} /> : null}
                        </Card>
                    ))}
                    {LISTS.map(([title, module, list, field, help]) => {
                        const rows = ((list ? modules[module]?.[list] : modules[module]) || []).map((row, at) => ({ ...row, at })).filter((row) => !notOurs(list, row))
                        if (help ? !sells && !productRows.length && !rows.some((row) => row[field]) : list && !fit.part(`link:${module}`) && rows.every((row) => row[field])) return null
                        const card = (
                            <LinkList
                                key={title}
                                title={title}
                                rows={rows}
                                field={field}
                                accounts={help ? income : accounts}
                                help={help}
                                onChange={(index, value) => (list ? onListField(module, list, rows[index].at, field, value) : onPaymentMethod(rows[index].at, value))}
                            />
                        )
                        return help ? <Fragment key={title}>{card}<ProductAccounts rows={productRows} accounts={income} products={products || []} onChange={(next) => onField('sales', 'productMappings', next)} /></Fragment> : card
                    })}
                </>
            )}
        </>
    )
}

export default AccountingLinks
