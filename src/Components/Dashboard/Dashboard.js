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
import Sales from '../Sales/Sales'
import PointOfSales from '../PointOfSales/PointOfSales'
import Delivery from '../Delivery/Delivery'
import Inventory from '../Inventory/Inventory'
import Assets from '../Assets/Assets'
import Accommodation from '../Accommodation/Accommodation'
import Purchase from '../Purchase/Purchase'
import Expenses from '../Expenses/Expenses'
import Settings from '../Settings/Settings'
import Journals from '../Journals/Journals'
import LicenseExpired from '../LandingPage/LicenseExpired'
import BusinessPartners from '../BusinessPartners/BusinessPartners'
import BusinessCentral from '../BusinessCentral/BusinessCentral'
import { Button, Card, Loading, Paged } from '../Shared/ui/kit'
import { getLedgerSetupStatus } from './moduleSetup'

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

const LedgerConfigurationBlock = ({ status, onOpenAccounting, onOpenCOA }) => (
    <main className='ux shell-block'>
        <Card
            title={`${status.title} needs setting up first`}
            description='Postings, approvals, balances and reports depend on these settings and account links.'
            footer={<><Button onClick={onOpenCOA}>Open Journals & COA</Button><Button variant='primary' onClick={onOpenAccounting}>Open Settings</Button></>}
            flush
        >
            <MissingList title='Settings to complete' items={status.settingMissing} />
            <MissingList title='Account links to complete' items={status.ledgerMissing} />
        </Card>
    </main>
)

const Dashboard = ()=>{
    const {
        dashList, companyRecord, subscriptionState, showSubscriptionBanner,
        settings, chartOfAccounts, settingsLoadState, chartOfAccountsLoadState,
        enabledModules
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
            if (!(enabledModules || []).includes(path)) {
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
                })
                if (setupStatus.checking) return <SetupCheckingBlock title={setupStatus.title} />
                if (setupStatus.ready) return element
                return (
                    <LedgerConfigurationBlock
                        status={setupStatus}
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
            }else if (path === 'settings' && may('settings')){
                setView(<Settings/>)
            }else{
                setView('')
            }
        }
    },[params,companyRecord,subscriptionState,settings,chartOfAccounts,settingsLoadState,chartOfAccountsLoadState,Navigate,dashList,enabledModules])
    return(
        <>
            <div className='dashboard'>
                <SideNav/>  
                <div className='mainview'>
                    {showSubscriptionBanner && (
                        <div className={`ux shell-banner ${subscriptionState?.isSuspended ? 'critical' : 'warning'}`}>
                            <div>
                                <strong>
                                {subscriptionState?.trialActive && !subscriptionState?.hasConfiguredSubscription
                                    ? `Free trial ends in ${subscriptionState?.trialDaysRemaining ?? '--'} day(s).`
                                    : (subscriptionState?.isSuspended
                                      ? 'Workspace subscription is inactive.'
                                      : `Subscription expires in ${subscriptionState?.daysToExpiry ?? '--'} day(s).`)}
                                </strong>
                                <span>
                                {subscriptionState?.trialActive && !subscriptionState?.hasConfiguredSubscription
                                    ? `Your ${subscriptionState?.trialDaysRemaining ?? '--'}-day trial is active until ${subscriptionState?.trialExpiresAt ? new Date(Number(subscriptionState.trialExpiresAt)).toLocaleDateString() : '--'}. Subscribe now to avoid interruption.`
                                    : (subscriptionState?.isSuspended
                                      ? 'Renew or reactivate this tenant from Settings to restore full access.'
                                      : `Current plan ends on ${subscriptionState?.expiresAt ? new Date(Number(subscriptionState.expiresAt)).toLocaleDateString() : '--'}.`)}
                                </span>
                            </div>
                            {companyRecord?.status === 'admin' && <Button small onClick={() => Navigate('/settings?view=billing')}>Open Billing</Button>}
                        </div>
                    )}
                    {view}
                </div>
            </div>
        </>
    )
}

export default Dashboard
