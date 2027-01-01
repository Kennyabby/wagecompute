import { useState } from 'react'
import { IoAdd, IoChevronForward } from 'react-icons/io5'
import { fitsIndustry } from '../Shared/industryFit'
import { Button, Card, Check, Dialog, Empty, Field, Paged, SearchBox, SectionHead, SlideOver, Switch, Tabs, Tag } from '../Shared/ui/kit'
import { AccountOptions } from './AccountingLinks'
import OfflineSyncPassword from './OfflineSyncPassword'
import { buysNow, sellsNow, soldFrom } from '../../Resources/locations'
import { twoDp } from '../../Resources/twoDp'

// What each list shows, and the one field that identifies a record in it.
// Saving finds the record by that field, so it is fixed once created: a new
// value would match nothing and the change would be lost.
const LISTS = {
    warehouses: {
        noun: 'warehouse',
        identity: 'name',
        about: 'The places you sell from, receive purchases into and keep stock in.',
        columns: [
            ['Sales', (row) => (sellsNow(row) ? <Tag tone='good'>Sales made here</Tag> : 'No new sales')],
            ['Purchases', (row) => (row.purchase ? <Tag tone='good'>Primary purchase location</Tag> : buysNow(row) ? <Tag>Goods received here</Tag> : 'No new purchases')],
            ['Categories', (row) => (row.productCategories || []).length, 'is-num'],
            ['Payment methods', (row) => (row.paymentMethods || []).length, 'is-num'],
        ],
    },
    uom: {
        noun: 'unit',
        identity: 'code',
        about: 'The units products are bought, sold and counted in.',
        columns: [['Code', (row) => row.code], ['Type', (row) => row.type], ['Base unit', (row) => row.base || 'Fixed Base'], ['Multiplier', (row) => row.multiple, 'is-num']],
    },
    product_categories: {
        noun: 'category',
        identity: 'code',
        about: 'How products are grouped. Each warehouse chooses which categories it sells.',
        columns: [['Code', (row) => row.code], ['Type', (row) => row.type]],
    },
    paymentMethods: {
        noun: 'payment method',
        identity: 'i_d',
        about: 'The accounts money is received into and paid from, and where each one can be used.',
        columns: [['ID', (row) => row.i_d], ['Type', (row) => row.type], ['Account number', (row) => row.account], ['Used in', (row) => `${(row.modules || []).length} area${(row.modules || []).length === 1 ? '' : 's'}`]],
    },
    posSettings: {
        noun: 'POS mode',
        identity: 'name',
        about: 'How the point of sale works. One mode is active at a time.',
        columns: [['Type', (row) => row.type], ['Status', (row) => (row.active ? <Tag tone='good'>Active</Tag> : <Tag>Not active</Tag>)], ['Session Manager', (row) => (row.requireSessionManager === true ? 'Required' : 'Not used')]],
    },
}
const listOf = (setting) => LISTS[setting?.name] || { noun: 'item', identity: 'name', about: '', columns: [] }

// Single settings with a form of their own, always shown, whether or not they
// have been saved before.
const SINGLES = [
    { name: 'posReconciliation', desc: 'POS Reconciliation', prop: 'locations' },
    { name: 'backlogAccess', desc: 'Backlog Access', prop: 'hours' },
    // Kept in its own collection on the server, which saves only a hash, so
    // the card loads and saves it itself.
    { name: 'offlineSyncLock', desc: 'Offline Sync', prop: 'password' },
]

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const orDash = (value) => (value === undefined || value === null || value === '' ? '-' : value)
const flip = (value) => (values) => (values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value])

const GeneralConfig = (props) => {
    const { groups, setting, onSetting, item, panelOpen, onNew, onOpen, centralCompany, enabledModules } = props
    const fit = fitsIndustry(centralCompany, enabledModules)
    const [query, setQuery] = useState('')
    const tabs = [...groups, ...SINGLES].filter((tab) => fit.part(`config:${tab.name}`))
    const list = listOf(setting)
    const isSingle = SINGLES.some((single) => single.name === setting?.name)
    const listed = Array.isArray(setting?.[setting?.prop]) ? setting[setting.prop] : []
    // Restaurant mode only where food is served. The mode in use always shows.
    const all = setting?.name === 'posSettings' ? listed.filter((mode) => mode.type !== 'restaurant' || mode.active || fit.part('pos:restaurant')) : listed
    const oneMode = setting?.name === 'posSettings' && all.length === 1
    const wanted = query.trim().toLowerCase()
    const shown = all.filter((row) => !wanted || [row.name, row.code, row.i_d].some((value) => String(value ?? '').toLowerCase().includes(wanted)))

    return (
        <>
            <SectionHead title='General Config' description='The lists and rules the other modules rely on.' />
            <Tabs
                label='General Config sections'
                items={tabs.map((tab) => ({ key: tab.name, label: tab.desc }))}
                value={setting?.name || ''}
                onChange={(name) => { setQuery(''); onSetting(tabs.find((tab) => tab.name === name)) }}
            />
            {!setting ? <Card><Empty title='Nothing is open'>Choose a section above.</Empty></Card> : null}
            {setting?.name === 'backlogAccess' ? <BacklogAccess {...props} /> : null}
            {setting?.name === 'posReconciliation' ? <PosReconciliation {...props} /> : null}
            {setting?.name === 'offlineSyncLock' ? <OfflineSyncPassword /> : null}
            {setting && !isSingle ? (
                <>
                    <div className='ux-toolbar'>
                        {all.length > 8
                            ? <SearchBox label={`Search ${setting.desc}`} value={query} onChange={(event) => setQuery(event.target.value)} />
                            : <p className='ux-muted settings-about'>{oneMode ? 'How the tills run.' : list.about}</p>}
                        {/* POS modes are fixed, so there is nothing to create there. */}
                        {setting.name !== 'posSettings' && <Button variant='primary' className='settings-push' onClick={onNew}><IoAdd /> Create New</Button>}
                    </div>
                    <Card flush>
                        {shown.length ? (
                            <Paged rows={shown} label={setting.desc} resetKey={`${setting.name}|${wanted}`} followNew>{(pageRows) => <table className='ux-table'>
                                <thead><tr><th>Name</th>{list.columns.map(([label, , align]) => <th key={label} className={align}>{label}</th>)}<th aria-label='Open' /></tr></thead>
                                <tbody>
                                    {pageRows.map((row, index) => (
                                        <tr key={`${row[list.identity]}-${index}`} className={`is-link${panelOpen && item?.[list.identity] === row[list.identity] ? ' is-selected' : ''}`} onClick={() => onOpen(row)}>
                                            <td><button type='button' className='ux-row-button'>{row.name || row.code || 'No name'}</button></td>
                                            {list.columns.map(([label, read, align]) => <td key={label} data-label={label} className={align}>{orDash(read(row))}</td>)}
                                            <td className='is-end settings-chevron'><IoChevronForward aria-hidden='true' /></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>}</Paged>
                        ) : <Empty>{wanted ? 'Nothing matches that search.' : `No ${setting.desc} yet.`}</Empty>}
                    </Card>
                </>
            ) : null}
            {panelOpen && item && setting ? <ItemPanel {...props} /> : null}
        </>
    )
}

const ItemPanel = ({
    setting, item, isNew, onItem, onItemModule, setItem, onSave, onDelete, onClose, canDelete,
    warehouses, categories, paymentMethods, posModes, accounts, sessionPeriods, paymentModules,
    chosenCategories, setChosenCategories, chosenMethods, setChosenMethods, centralCompany, enabledModules,
}) => {
    const [confirming, setConfirming] = useState(false)
    const list = listOf(setting)
    const kind = setting.name
    // The same rule as the list of modes, so a shop cannot pick restaurant here either.
    const servesFood = fitsIndustry(centralCompany, enabledModules).part('pos:restaurant')
    const typesShown = kind === 'posSettings' && !servesFood ? setting.types?.filter((type) => type !== 'restaurant' || item.type === type) : setting.types
    const fixed = (field) => !isNew && field === list.identity
    const fixedHint = `The ${list.noun} is found by this, so it can't be changed after it is created.`
    const toggle = (name, label, hint, checked = !!item[name], disabled = false) => <Switch name={name} label={label} hint={hint} checked={checked} disabled={disabled} onChange={onItem} />
    const activeMode = posModes.find((mode) => mode.active)
    const otherActive = posModes.find((mode) => mode.active && mode.name !== item.name)
    const restaurant = item.type === 'restaurant'

    return (
        <>
            <SlideOver
                title={isNew ? `New ${list.noun}` : (item.name || capital(list.noun))}
                subtitle={setting.desc}
                onClose={onClose}
                footer={(
                    <>
                        {canDelete && !isNew && kind !== 'posSettings' ? <Button variant='danger' className='ux-push' onClick={() => setConfirming(true)}>Delete</Button> : null}
                        <Button onClick={onClose}>Close</Button>
                        <Button variant='primary' onClick={onSave}>Save Configuration</Button>
                    </>
                )}
            >
                <div className='ux-block ux-grid'>
                    {kind === 'paymentMethods' && (
                        <Field label='Payment ID' hint={fixed('i_d') ? fixedHint : ''}><input name='i_d' value={item.i_d ?? ''} disabled={fixed('i_d')} onChange={onItem} /></Field>
                    )}
                    {['uom', 'product_categories'].includes(kind) && (
                        <Field label='Reference Code' hint={fixed('code') ? fixedHint : ''}><input name='code' value={item.code ?? ''} disabled={fixed('code')} onChange={onItem} /></Field>
                    )}
                    <Field label='Display Name' hint={fixed('name') ? fixedHint : ''}><input name='name' value={item.name ?? ''} disabled={fixed('name')} onChange={onItem} /></Field>
                    {['uom', 'product_categories', 'paymentMethods', 'posSettings'].includes(kind) && (
                        <Field label='Classification Type'>
                            <select name='type' value={item.type ?? ''} onChange={onItem}>
                                <option value=''>Select Type</option>
                                {typesShown?.map((type) => <option key={type} value={type}>{type}</option>)}
                            </select>
                        </Field>
                    )}
                    {kind === 'uom' && (
                        <>
                            <Field label='Base Unit'>
                                <select name='base' value={item.base ?? ''} onChange={onItem}>
                                    <option value=''>Fixed Base</option>
                                    {setting.bases?.map((base) => <option key={base} value={base}>{base}</option>)}
                                </select>
                            </Field>
                            <Field label='Multiplier'><input name='multiple' type='number' value={item.multiple ?? ''} onChange={onItem} /></Field>
                        </>
                    )}
                    {kind === 'paymentMethods' && (
                        <Field label='Bank/Account Number' wide><input name='account' value={item.account ?? ''} placeholder='Enter bank account number or wallet reference' onChange={onItem} /></Field>
                    )}
                </div>

                {kind === 'warehouses' && (
                    <>
                        <div className='ux-block'>
                            {toggle('salesLocation', 'Sales can be made here', sellsNow(item) ? 'Shows in the sales post lists in POS, Delivery and Sales.' : 'Hidden from the sales post lists for new sales. Sales already made here still show in records and reports.', sellsNow(item))}
                            {toggle('purchaseLocation', 'Purchases can be received here', item.purchase ? 'Always on for the primary purchase location.' : buysNow(item) ? 'Shows in the Goods go to list on purchases.' : 'Hidden from the Goods go to list for new purchases. Purchases already received here keep their location.', buysNow(item), !!item.purchase)}
                            {toggle('purchase', 'Primary Purchase Location', item.purchase && warehouses.some((place) => place.purchase && place.name !== item.name) ? 'Saving will turn this off for the current primary purchase location. New purchases go here when no other location is chosen.' : 'New purchases go here when no other location is chosen.')}
                        </div>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Allowed Categories</h3>
                            <div className='ux-checks'>
                                {categories.map((category, index) => <Check key={`${category.code}-${index}`} label={category.name || category.code} checked={chosenCategories.includes(category.code)} onChange={() => setChosenCategories(flip(category.code))} />)}
                            </div>
                        </div>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Allowed Payment Methods</h3>
                            <div className='ux-checks'>
                                {paymentMethods.map((method, index) => <Check key={`${method.name}-${index}`} label={method.name} checked={chosenMethods.includes(method.name)} onChange={() => setChosenMethods(flip(method.name))} />)}
                            </div>
                        </div>
                    </>
                )}

                {kind === 'paymentMethods' && (
                    <>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Assign To</h3>
                            <div className='ux-checks'>
                                {paymentModules.map((module) => <Check key={module.value} label={module.label} checked={(item.modules || []).includes(module.value)} onChange={() => onItemModule(module.value)} />)}
                            </div>
                            {!(item.modules || []).length && <p className='ux-note settings-inset'>Not assigned to any module yet, so it won't be selectable anywhere until you check at least one above.</p>}
                        </div>
                        <div className='ux-block'>
                            {toggle('allowOverdraft', 'Allow payment without enough money', "When off, Purchase, Expenses, and Corporate Vendor payments from this account are blocked once its balance can't cover the amount. Manual Journal postings are never affected either way.", item.allowOverdraft !== false)}
                            {toggle('autoClearEnabled', 'Automatic Account Clearing', "When on, after Session Manager closes and automatic sales posting runs, this method's account balance is swept to the receiving account below (Dr receiving account, Cr this account) so it starts the next day at zero.")}
                            {item.autoClearEnabled && (
                                <Field label='Auto-Clear Receiving Account'>
                                    <select value={item.clearingAccountCode || ''} onChange={(event) => { const { value } = event.target; setItem((prev) => ({ ...prev, clearingAccountCode: value })) }}>
                                        <AccountOptions accounts={accounts} />
                                    </select>
                                </Field>
                            )}
                        </div>
                    </>
                )}

                {kind === 'posSettings' && (
                    <>
                        <div className='ux-block'>
                            {toggle('active', 'Active Status', item.active && otherActive ? `Saving will turn off the currently active POS mode (${otherActive.name}).` : '')}
                        </div>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Terminal</h3>
                            <div className='ux-grid'>
                                <Field label='Terminal Size'><input name='size' type='number' value={item.size ?? ''} onChange={onItem} /></Field>
                                <Field label='Terminal Capacity'><input name='capacity' type='number' value={item.capacity ?? ''} onChange={onItem} /></Field>
                                <Field label='Session-End Hour (Auto)' wide>
                                    <select name='sessHour' value={item.sessHour ?? ''} onChange={onItem}>
                                        <option value=''>Select Session-End Hour</option>
                                        {sessionPeriods.map((hour) => <option key={hour} value={hour}>{hour}</option>)}
                                    </select>
                                </Field>
                            </div>
                        </div>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Sessions</h3>
                            {toggle('requireSessionManager', 'Require Session Manager', 'When on, the Session Manager has to be started before anyone can start a session, and stopped before a session can be ended. When off, users start and end their sessions at any time, and the Session Manager is not shown on the All Sessions page.', item.requireSessionManager === true)}
                            {item.requireSessionManager === true && toggle('stopManagerBeforeEnd', 'Stop the Session Manager before sessions end', "When on, a user's session can only be ended once the Session Manager has been stopped. When off, users with permission to end or start sessions can do so while the Session Manager is still running. This is the only place it can be changed.", item.stopManagerBeforeEnd !== false)}
                        </div>
                        <div className='ux-block'>
                            <h3 className='ux-section'>Operation and printing</h3>
                            {/* Products and Purchase read mark-up from the active POS mode only,
                                so a change on another mode looked like it did nothing. */}
                            {toggle('useMarkUp', 'Enable Sales Mark-Up', item.active ? '' : `Mark-up only applies to the active POS mode. ${activeMode?.name ? `${activeMode.name} is active now, so` : 'No POS mode is active now, so'} the Mark Up field on products and the mark-up on purchases will not show until ${item.name || 'this mode'} is made active.`)}
                            {toggle('printPaymentReceipt', 'Print Payment Receipts')}
                            {restaurant && toggle('printKitchenReceipt', 'Print Kitchen Receipts')}
                            {restaurant && toggle('printBarReceipt', 'Print Bar Receipts')}
                            {restaurant && toggle('printCustomerOrder', 'Print Customer Order')}
                            {toggle('automateOrderDelivery', 'Automate Order Delivery')}
                            {toggle('useOrderDateForPosting', 'Use Order Date for Inventory Posting', "When on, Sales Shipment/Return transactions from the POS and Delivery modules post to the order's own date. When off, they post to whatever date they're processed on.", item.useOrderDateForPosting !== false)}
                            {restaurant && toggle('automateKitchenDelivery', 'Automate Kitchen Delivery')}
                        </div>
                        <p className='ux-note settings-inset'>POS modes are built in, so they can't be deleted. Pick the one you want, make it active and save.</p>
                    </>
                )}
            </SlideOver>
            {confirming && (
                <Dialog
                    title={`Delete ${item.name || `this ${list.noun}`}?`}
                    onClose={() => setConfirming(false)}
                    onSubmit={() => { setConfirming(false); onDelete() }}
                    footer={<><Button onClick={() => setConfirming(false)}>Keep it</Button><Button variant='danger' type='submit'>Delete</Button></>}
                >
                    <p>It is removed from {setting.desc} for everyone in this workspace.</p>
                </Dialog>
            )}
        </>
    )
}

const BacklogAccess = ({ backlogHours, backlogDraft, setBacklogDraft, canConfigure, onSaveBacklog }) => (
    <Card
        title='Backlog Access'
        description='Backlog access (allowBacklogs in Team Access) lets someone see and work on earlier days, for example to post a sale that was missed. It ends by itself this many hours after it is given, so it does not stay on if nobody takes it back. A different length can be set for one person when it is given.'
        footer={<Button variant='primary' onClick={onSaveBacklog} disabled={!canConfigure}>Save Configuration</Button>}
    >
        <Field label='Backlog access lasts (hours)' hint={`Currently ${backlogHours} hours. Changing this applies to grants given from now on, and to anyone who already has backlog access without a length of their own.`}>
            <input className='settings-short' type='number' min='1' max='720' value={twoDp(backlogDraft)} disabled={!canConfigure} onChange={(event) => setBacklogDraft(event.target.value)} />
        </Field>
    </Card>
)

const PosReconciliation = ({ reconciliation, setReconciliation, onReconciliationLocation, warehouses, canConfigure, onSaveReconciliation }) => {
    const places = warehouses.filter(soldFrom)
    return (
        <Card
            title='POS Reconciliation'
            description="When enabled, POS agents must save a closing-stock reconciliation for every selected location before that session manager's session can be ended. Only the locations selected below appear in the Reconciliation add-stock screen."
            footer={<Button variant='primary' onClick={onSaveReconciliation} disabled={!canConfigure}>Save Configuration</Button>}
        >
            <Switch
                label='Require Reconciliation Before Ending Session'
                checked={!!reconciliation.enabled}
                disabled={!canConfigure}
                onChange={(event) => { const { checked } = event.target; setReconciliation((prev) => ({ ...prev, enabled: checked })) }}
            />
            <h4 className='ux-section ux-divider'>Locations Included in Reconciliation Validation</h4>
            {places.length ? (
                <div className='ux-checks'>
                    {places.map((place, index) => <Check key={`${place.name}-${index}`} label={place.name} checked={(reconciliation.locations || []).includes(place.name)} disabled={!canConfigure} onChange={() => onReconciliationLocation(place.name)} />)}
                </div>
            ) : <Empty>No sales locations set up yet. Turn on Sales can be made here for a warehouse first.</Empty>}
        </Card>
    )
}

export default GeneralConfig
