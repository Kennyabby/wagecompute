import './Dashboard.css'

import { useEffect, useState, useContext } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import SideNav from '../SideNav/SideNav'
import DashView from '../DashView/DashView'
import Employees from '../Employees/Employees'
import Positions from '../Positions/Positions'
import Departments from '../Departments/Departments'
import Attendance from '../Attendance/Attendance'
import Payroll from '../Payroll/Payroll'
import HRM from '../HRM/HRM'
import Sales from '../Sales/Sales'
import PointOfSales from '../PointOfSales/PointOfSales'
import Delivery from '../Delivery/Delivery'
import Inventory from '../Inventory/Inventory'
import ReconcileStock from '../Inventory/ReconcileStock'
import Assets from '../Assets/Assets'
import Accommodation from '../Accommodation/Accommodation'
import Purchase from '../Purchase/Purchase'
import Expenses from '../Expenses/Expenses'
import Settings from '../Settings/Settings'
import Journals from '../Journals/Journals'
import LicenseExpired from '../LandingPage/LicenseExpired'
import BusinessPartners from '../BusinessPartners/BusinessPartners'
import BusinessCentral from '../BusinessCentral/BusinessCentral'
import Folios from '../Folios/Folios'
import PriceLists from '../PriceLists/PriceLists'
import Returns from '../Returns/Returns'
import FrontOffice from '../FrontOffice/FrontOffice'
import Kitchen from '../Kitchen/Kitchen'
import Controlled from '../Controlled/Controlled'
import Forecourt from '../Forecourt/Forecourt'
import LandedCost from '../LandedCost/LandedCost'
import RecurringBilling from '../RecurringBilling/RecurringBilling'
import DeliveryRuns from '../DeliveryRuns/DeliveryRuns'
import CostLines from '../CostLines/CostLines'
import Budgets from '../Budgets/Budgets'
import AssetCare from '../AssetCare/AssetCare'
import Projects from '../Projects/Projects'
import Sites from '../Sites/Sites'
import Grants from '../Grants/Grants'
import Fleet from '../Fleet/Fleet'
import Farm from '../Farm/Farm'
import Manufacturing from '../Manufacturing/Manufacturing'
import School from '../School/School'
import Clinic from '../Clinic/Clinic'
import { Button, Card, Loading, Paged } from '../Shared/ui/kit'
import { fitsIndustry } from '../Shared/industryFit'
import { getLedgerSetupStatus } from './moduleSetup'
import SubscriptionBanner from './SubscriptionBanner'
import DemoSwitcher from './DemoSwitcher'
import { GuideProvider, useGuide } from '../Shared/Guide/GuideContext'

const SetupCheckingBlock = ({ title }) => (
    <main className='ux shell-block' role='status' aria-live='polite'>
        <Card title={`Opening ${title || 'this module'}`} description='Checking its settings and account links.'><Loading label='Checking the set-up' rows={3} /></Card>
    </main>
)

const MissingList = ({ title, items }) => (items?.length ? (
    <section className='shell-missing'>
        <h4>{title} ({items.length})</h4>
        <Paged rows={items} label={title.toLowerCase()} size={8}>{(shown) => <ul>{shown.map((item) => <li key={item}>{item}</li>)}</ul>}</Paged>
    </section>
) : null)

// The setup helper is asked about the module by name only. The missing
// list can quote payment method and room names, which are workspace records
// and stay out of the free AI service (owner decision, 28 Dec 2026).
// The question the setup helper gets from this screen. It is built from
// helperMissing, which names no records, because the helper runs on free AI
// services that may keep what they are sent.
const setupQuestion = (status, admin) => {
    const gaps = (status.helperMissing || []).slice(0, 12)
    return [
        `I am on the ${status.title} setup screen.`,
        gaps.length ? 'Still to do:' : '',
        ...gaps.map((gap) => `- ${gap}`),
        admin ? '' : 'I am not an admin in this workspace.',
        'What do I need to do, in order, and on which screen?',
    ].filter(Boolean).join('\n').slice(0, 1400)
}

const LedgerConfigurationBlock = ({ status, admin, onOpenAccounting, onOpenCOA }) => {
    const guide = useGuide()
    // While this screen shows, the module's tour waits; it is offered once
    // the setup is done and the module itself appears.
    const hold = guide?.holdTours
    useEffect(() => {
        if (!hold) return undefined
        hold(true)
        return () => hold(false)
    }, [hold])
    return (
        <main className='ux shell-block'>
            <Card
                title={`${status.title} needs setting up first`}
                description='Postings, approvals, balances and reports depend on these settings and account links.'
                footer={<>
                    {guide && <Button onClick={() => guide.openHelper(setupQuestion(status, admin))}>Help me set this up</Button>}
                    <Button onClick={onOpenCOA}>Open Journals & COA</Button>
                    <Button variant='primary' onClick={onOpenAccounting}>Open Settings</Button>
                </>}
                flush
            >
                <MissingList title='Settings to complete' items={status.settingMissing} />
                <MissingList title='Account links to complete' items={status.ledgerMissing} />
            </Card>
        </main>
    )
}

const Dashboard = ()=>{
    const {
        dashList, company, companyRecord, subscriptionState, showSubscriptionBanner,
        settings, chartOfAccounts, settingsLoadState, chartOfAccountsLoadState,
        enabledModules, centralCompany
    } = useContext(ContextProvider)
    const [view, setView] = useState(null)
    const params = useParams()
    const Navigate = useNavigate()

    useEffect(()=>{
        const path = params.id
        if (dashList.includes(path)){
            if (subscriptionState?.isSuspended && path !== 'settings') {
                setView(<LicenseExpired />)
                return
            }
            // On HRM the basic HR addresses open the matching HRM tab, so saved
            // links and a default page set before the switch still work.
            const HRM_TABS = { employees: 'employees', departments: 'lists', positions: 'lists', attendance: 'attendance', payroll: 'payroll' }
            if (HRM_TABS[path] && (enabledModules || []).includes('hrm-employees')) {
                Navigate(`/hrm?tab=${HRM_TABS[path]}`, { replace: true })
                return
            }
            // HRM opens with its free part, so a workspace whose HRM payment
            // lapsed still reaches its records, as basic Employees does.
            if (!(enabledModules || []).includes(path === 'hrm' ? 'hrm-employees' : path)) {
                setView(
                    <main className='ux shell-block'>
                        <Card
                            title='This module is not in your plan'
                            description='An admin can add it in Settings, under Billing.'
                            footer={companyRecord?.status === 'admin' && path !== 'settings' ? <Button variant='primary' onClick={() => Navigate('/settings?view=billing')}>Open Billing</Button> : null}
                        />
                    </main>
                )
                return
            }
            // The same test SideNav uses for its menu, so a link it shows opens.
            const may = (permission) => companyRecord?.status === 'admin'
                || !!companyRecord?.permissions?.some((held) => held === permission || held === 'all')
            const guardPage = (page, element) => {
                const setupStatus = getLedgerSetupStatus(page, settings, chartOfAccounts, {
                    settingsLoaded: settingsLoadState?.loaded || settings?.length > 0,
                    chartLoaded: chartOfAccountsLoadState?.loaded || chartOfAccounts?.length > 0,
                    fit: fitsIndustry(centralCompany, enabledModules),
                })
                if (setupStatus.checking) return <SetupCheckingBlock title={setupStatus.title} />
                if (setupStatus.ready) return element
                return (
                    <LedgerConfigurationBlock
                        status={setupStatus}
                        admin={companyRecord?.status === 'admin'}
                        onOpenCOA={() => Navigate('/journals')}
                        onOpenAccounting={() => Navigate('/settings?view=accounting')}
                    />
                )
            }
            if (path === 'dashboard' && may('dashboard')){
                setView(guardPage(path, <DashView/>))
            }else if (path === 'employees' && may('employees')){
                setView(<Employees/>)
            }else if (path === 'departments' && may('departments')){
                setView(<Departments/>)
            }
            else if (path === 'positions' && may('positions')){
                setView(<Positions/>)
            }
            else if (path === 'attendance' && may('attendance')){
                setView(guardPage(path, <Attendance/>))
            }
            else if (path === 'payroll' && may('payroll')){
                setView(guardPage(path, <Payroll/>))
            }else if (path === 'hrm'){
                // HRM has its own permissions; the page asks the server what
                // this person holds and every HRM route checks it again.
                setView(<HRM/>)
            }else if (path === 'pos' && may('pos')){
                setView(guardPage(path, <PointOfSales/>))
            }else if (path === 'delivery' && may('delivery')){
                setView(guardPage(path, <Delivery/>))
            }else if (path === 'sales' && may('sales')){
                setView(guardPage(path, <Sales/>))
            }else if (path === 'business-partners' && may('business-partners')){
                setView(guardPage(path, <BusinessPartners/>))
            }else if (path === 'inventory' && may('inventory')){
                setView(guardPage(path, <Inventory/>))
            }else if (path === 'inventory' && may('reconcile_inventory')){
                // Reconcile inventory opens the stock count and nothing else
                // in Inventory. The server refuses the rest to them as well.
                setView(guardPage(path, <ReconcileStock standalone/>))
            }else if (path === 'assets' && may('assets')){
                setView(guardPage(path, <Assets/>))
            }else if (path === 'accommodations' && may('accommodations')){
                setView(guardPage(path, <Accommodation/>))
            }else if (path === 'purchase' && may('purchase')){
                setView(guardPage(path, <Purchase/>))
            }else if (path === 'expenses' && may('expenses')){
                setView(guardPage(path, <Expenses/>))
            }else if ((path === 'journals' || path === 'reports') && (
                may('journals') || may('reports')
            )){
                setView(<Journals/>)
            }else if (path === 'business-central' && may('business-central')){
                // Not wrapped in guardPage: this module reads from the
                // tenant's Business Central server and needs none of the
                // warehouse, category or chart of accounts setup the native
                // modules wait for.
                setView(<BusinessCentral/>)
            }else if (path === 'folios' && may('folios')){
                setView(guardPage(path, <Folios/>))
            }else if (path === 'price-lists' && may('price-lists')){
                setView(guardPage(path, <PriceLists/>))
            }else if (path === 'returns' && may('returns')){
                setView(guardPage(path, <Returns/>))
            }else if (path === 'front-office' && may('front-office')){
                setView(guardPage(path, <FrontOffice/>))
            }else if (path === 'kitchen' && may('kitchen')){
                setView(guardPage(path, <Kitchen/>))
            }else if (path === 'forecourt' && may('forecourt')){
                setView(guardPage(path, <Forecourt/>))
            }else if (path === 'landed-cost' && may('landed-cost')){
                setView(guardPage(path, <LandedCost/>))
            }else if (path === 'recurring-billing' && may('recurring-billing')){
                setView(guardPage(path, <RecurringBilling/>))
            }else if (path === 'delivery-runs' && may('delivery-runs')){
                setView(guardPage(path, <DeliveryRuns/>))
            }else if (path === 'cost-lines' && may('cost-lines')){
                setView(guardPage(path, <CostLines/>))
            }else if (path === 'budgets' && ['budgets', 'reports', 'manage_budgets', 'approve_budgets'].some(may)){
                // Budgets are read with Reports, and an approver needs no page of their own.
                setView(guardPage(path, <Budgets/>))
            }else if (path === 'asset-care' && may('asset-care')){
                setView(guardPage(path, <AssetCare/>))
            }else if (path === 'projects' && may('projects')){
                setView(guardPage(path, <Projects/>))
            }else if (path === 'sites' && ['sites', 'approve_requisition'].some(may)){
                // Someone who only approves requisitions sees those and nothing else.
                setView(guardPage(path, <Sites/>))
            }else if (path === 'grants' && ['grants', 'approve_grant_spend'].some(may)){
                setView(guardPage(path, <Grants/>))
            }else if (path === 'fleet' && may('fleet')){
                setView(guardPage(path, <Fleet/>))
            }else if (path === 'farm' && may('farm')){
                setView(guardPage(path, <Farm/>))
            }else if (path === 'manufacturing' && may('manufacturing')){
                setView(guardPage(path, <Manufacturing/>))
            }else if (path === 'school' && ['school', 'approve_discounts'].some(may)){
                // Someone who only approves discounts sees those and nothing else.
                setView(guardPage(path, <School/>))
            }else if (path === 'clinic' && may('clinic')){
                setView(guardPage(path, <Clinic/>))
            }else if (path === 'controlled' && may('controlled')){
                setView(guardPage(path, <Controlled/>))
            }else if (path === 'settings' && may('settings')){
                setView(<Settings/>)
            }else{
                setView('')
            }
        }
    },[params,companyRecord,subscriptionState,settings,chartOfAccounts,settingsLoadState,chartOfAccountsLoadState,Navigate,dashList,enabledModules,centralCompany])
    return(
        <GuideProvider path={params.id}>
            <div className='dashboard'>
                <SideNav/>  
                <div className='mainview'>
                    <DemoSwitcher />
                    {showSubscriptionBanner && (
                        <SubscriptionBanner
                            state={subscriptionState}
                            company={company}
                            admin={companyRecord?.status === 'admin'}
                            onOpenBilling={() => Navigate('/settings?view=billing')}
                        />
                    )}
                    {view}
                </div>
            </div>
        </GuideProvider>
    )
}

export default Dashboard
