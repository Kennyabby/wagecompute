import { useContext, useEffect } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { Facts, History, naira, nameAndId, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { EXPECTED_LABEL } from '../Shared/expectedCosts'
import { choices, ModuleTabs, Open, Panel, plainChoices, Reports, Section, Sub, useAsk, whyField } from '../Shared/moduleKit'
import { useCostLines, CostLinePicker } from '../Shared/costLines'
import { printPaper } from '../../utils/paperPdf'
import { undoForm } from '../Sites/siteForms'

/**
 * Fleet and haulage: vehicles, drivers and when their papers run out, trips
 * from planning to settling the driver's cash, fuel, and invoices for
 * haulage. Repairs stay in Asset care (wageserver Fleet/fleet.js).
 */
const TRIP = { planned: ['Planned', ''], 'on the road': ['On the road', 'warn'], delivered: ['Delivered', 'good'], cancelled: ['Cancelled', ''] }
const HOW = { paid: 'Paid at the station', bill: 'On a vendor’s bill', stock: 'From our own tank or store', trip: 'From the cash the driver carries' }
const tagOf = (map, s) => <Tag tone={map[s]?.[1]}>{map[s]?.[0] || s}</Tag>
const onOff = (r) => (r.status === 'active' ? <Tag tone='good'>In use</Tag> : 'Not in use')

const Fleet = () => {
    const { fileSrc } = useContext(ContextProvider)
    const page = useModulePage('fleet', 'Fleet and haulage')
    const { data, who, link, expected } = page
    const costs = useCostLines()
    const { asked, from, back } = useAskedFor('open')
    const [at, setAt] = useKept('open', null)
    const [ask, form] = useAsk(page)
    const may = data?.may || {}
    const LISTS = data ? { trip: [data.trips, 'tripNo'], vehicle: [data.vehicles, 'plateNo'], driver: [data.drivers, 'employeeId'], fuel: [data.fuel, 'fuelNo'] } : {}
    useEffect(() => {
        const hit = asked && Object.entries(LISTS).map(([kind, [list, no]]) => [kind, list.find((x) => [x._id, x[no]].includes(asked))]).find(([, x]) => x)
        if (hit) setAt({ kind: hit[0], id: hit[1]._id })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!data])
    const open = at && LISTS[at.kind]?.[0].find((x) => x._id === at.id)
    const close = () => setAt(null)
    const button = (kind, id, words) => (LISTS[kind][0].some((x) => x._id === id) ? <Open onClick={() => setAt({ kind, id })}>{words}</Open> : words || '-')
    const vehicleButton = (r) => button('vehicle', r.vehicleId, `${r.vehicleName} (${r.plateNo})`)
    const tags = (f, set) => (costs.on ? { name: 'costLines', kind: 'node', node: <fieldset className='mp-box'><legend>Cost lines</legend><div className='ux-grid'><CostLinePicker costs={costs} value={f.costLines} onChange={(v) => set({ costLines: v })} /></div></fieldset> } : null)
    const day = (label, name = 'day') => ({ name, label, kind: 'date', need: true, max: data.today })
    const inUse = (list, id) => list.filter((x) => x.status === 'active' || x._id === id)
    const vehicleOptions = (id) => inUse(data.vehicles, id).map((v) => [v._id, `${v.name} (${v.plateNo})`])
    const basisWords = (r) => (r.rate === undefined ? '' : `${naira(r.rate)} ${data.bases[r.basis] || ''}`)

    const writeVehicle = (was) => ask({
        title: was ? `Change ${was.name}` : 'Add a vehicle', label: 'Save the vehicle', path: 'vehicles/save', fixed: was ? { id: was._id } : {}, first: was ? { plateNo: was.plateNo, kind: was.kind, tonnes: was.tonnes || '', tankLitres: was.tankLitres || '', notes: was.notes, documents: was.documents, active: was.status === 'active' } : { documents: ['Insurance', 'Road worthiness', 'Vehicle licence'].map((name) => ({ name })), active: true },
        fields: [was ? null : { name: 'assetId', label: 'Asset', kind: 'select', need: true, options: choices(data.assets.filter((a) => !data.vehicles.some((v) => v.assetId === a.id)), (a) => `${a.name} (${a.no})`), hint: 'A vehicle is an asset first. Its meter and repairs are kept there.' }, { name: 'plateNo', label: 'Plate number', need: true, long: 20 }, { name: 'kind', label: 'Kind', long: 60, hint: 'Such as Tipper, Tanker or Pickup.' }, { name: 'tonnes', label: 'Tonnes it carries', kind: 'number' }, { name: 'tankLitres', label: 'Litres its tank holds', kind: 'number' }, { name: 'notes', label: 'Notes', kind: 'area' }, { name: 'documents', label: 'Papers', kind: 'lines', one: 'paper', add: 'Add a paper', hint: `You are told ${data.settings.warnDays} days before one runs out.`, cols: [{ name: 'name', label: 'Paper', need: true, long: 80 }, { name: 'number', label: 'Number', long: 60 }, { name: 'expiryDay', label: 'Runs out', kind: 'date' }] }, was ? { name: 'active', kind: 'tick', label: 'In use' } : null],
    })
    const writeDriver = (was) => ask({ title: was ? `Change ${was.name}` : 'Add a driver', label: 'Save the driver', path: 'drivers/save', fixed: was ? { id: was._id } : {}, first: was ? { licenceNo: was.licenceNo, licenceClass: was.licenceClass, expiryDay: was.expiryDay, phone: was.phone, active: was.status === 'active' } : { active: true }, fields: [was ? null : { name: 'employeeId', label: 'Employee', kind: 'select', need: true, options: choices(data.staff.filter((s) => !data.drivers.some((d) => d.employeeId === s.id))) }, { name: 'licenceNo', label: 'Licence number', long: 60 }, { name: 'licenceClass', label: 'Class', long: 30 }, { name: 'expiryDay', label: 'Licence runs out', kind: 'date' }, { name: 'phone', label: 'Phone', long: 30 }, was ? { name: 'active', kind: 'tick', label: 'Drives for us' } : null] })
    const writeRoute = (was) => ask({ title: was ? `Change ${was.name}` : 'Add a route', label: 'Save the route', path: 'routes/save', fixed: was ? { id: was._id } : {}, first: was ? { from: was.from, to: was.to, name: was.name, km: was.km, basis: was.basis, rate: was.rate, allowance: was.allowance, customerRates: (was.customerRates || []).map((r) => ({ ...r, id: r.customerId })), active: was.status === 'active' } : { basis: 'trip', customerRates: [], active: true }, fields: [{ name: 'from', label: 'From', need: true, long: 80 }, { name: 'to', label: 'To', need: true, long: 80 }, { name: 'name', label: 'Name', hint: 'Empty uses the two places.' }, { name: 'km', label: 'Kilometres', kind: 'number' }, { name: 'basis', label: 'Billed by', kind: 'select', blank: false, options: Object.entries(data.bases).map(([k, w]) => [k, w[2].toUpperCase() + w.slice(3)]) }, { name: 'rate', label: 'Usual rate', kind: 'number' }, { name: 'allowance', label: 'Driver’s allowance for a trip', kind: 'number' }, { name: 'customerRates', label: 'Rates for some customers', kind: 'lines', one: 'customer', add: 'Add a customer', cols: [{ name: 'customerId', label: 'Customer', kind: 'select', need: true, options: choices(data.customers, (c) => c.name) }, { name: 'rate', label: 'Rate', kind: 'number', need: true }] }, was ? { name: 'active', kind: 'tick', label: 'In use' } : null] })
    const writeTrip = (was) => ask({
        title: was ? `Change ${was.tripNo}` : 'Plan a trip', label: 'Save the trip', path: 'trips/save', fixed: was ? { id: was._id } : {}, first: was ? Object.fromEntries(['vehicleId', 'driverId', 'routeId', 'customerId', 'startDay', 'waybillNo', 'cargo', 'tonnes', 'runNo', 'note', 'costLines', ...(may.money ? ['rate'] : [])].map((k) => [k, was[k]])) : { startDay: data.today, costLines: [] },
        fields: (f, set) => {
            const r = data.routes.find((x) => x._id === f.routeId)
            return [
                { name: 'vehicleId', label: 'Vehicle', kind: 'select', need: true, options: vehicleOptions(was?.vehicleId) }, { name: 'driverId', label: 'Driver', kind: 'select', need: true, options: inUse(data.drivers, was?.driverId).map((d) => [d._id, nameAndId(d.name, d.employeeId)]) },
                { name: 'routeId', label: 'Route', kind: 'select', need: true, options: inUse(data.routes, was?.routeId).map((x) => [x._id, x.name]) }, { name: 'startDay', label: 'Leaves on', kind: 'date', need: true },
                { name: 'customerId', label: 'Billed to', kind: 'select', blank: 'Our own goods, not billed', options: choices(data.customers || [], (c) => `${c.name}${c.no ? ` (${c.no})` : ''}`) },
                f.customerId && may.money ? { name: 'rate', label: 'Rate', kind: 'number', hint: r ? `Empty uses the route: ${naira((r.customerRates || []).find((c) => c.customerId === f.customerId)?.rate ?? r.rate)} ${data.bases[r.basis]}.` : 'Empty uses the rate of the route.' } : null,
                { name: 'tonnes', label: 'Tonnes', kind: 'number', need: r?.basis === 'tonne' && !!f.customerId }, { name: 'waybillNo', label: 'Waybill number', long: 60 }, { name: 'cargo', label: 'Cargo', long: 300, wide: true }, { name: 'runNo', label: 'Delivery run', long: 40, hint: 'Its number, when the trip carries one from Delivery runs.' }, { name: 'note', label: 'Note', kind: 'area' }, tags(f, set),
            ]
        },
        onDone: (r) => setAt({ kind: 'trip', id: r.id }),
    })
    const logFuel = (trip) => ask({
        title: 'Log fuel', label: 'Save the fuel', path: 'fuel/save', first: { vehicleId: trip?.vehicleId || '', tripId: trip?._id || '', day: data.today, how: trip?.cash?.length && !trip.settled ? 'trip' : 'paid', costLines: [] },
        fields: (f, set) => [
            { name: 'vehicleId', label: 'Vehicle', kind: 'select', need: true, options: vehicleOptions(), also: () => ({ tripId: '' }) }, { name: 'tripId', label: 'Trip', kind: 'select', blank: 'Not for one trip', need: f.how === 'trip', options: data.trips.filter((t) => t.vehicleId === f.vehicleId && ['on the road', 'delivered'].includes(t.status)).slice(0, 50).map((t) => [t._id, `${t.tripNo}, ${t.routeName}, ${t.startDay}`]) }, day('Day'),
            { name: 'how', label: 'Paid', kind: 'select', blank: false, options: Object.entries(HOW) }, { name: 'litres', label: 'Litres', kind: 'number', need: true },
            ...(f.how === 'stock' ? [{ name: 'productId', label: 'Fuel product', kind: 'select', need: true, options: choices(data.products || []) }, { name: 'location', label: 'Taken from', kind: 'select', need: true, options: plainChoices(data.places || []) }] : [{ name: 'cost', label: 'What it cost', kind: 'number', need: true }]),
            f.how === 'paid' ? { name: 'method', label: 'Paid from', kind: 'select', need: true, options: plainChoices(data.methods || []) } : null,
            ...(f.how === 'bill' ? [{ name: 'vendorId', label: 'Vendor', kind: 'select', need: true, options: choices(data.vendors || [], (v) => `${v.name}${v.no ? ` (${v.no})` : ''}`) }, { name: 'vendorInvoiceNo', label: 'Their invoice number', long: 60 }] : []),
            { name: 'km', label: 'Odometer reads', kind: 'number', need: f.full, hint: 'Needed for a full tank.' }, { name: 'station', label: 'Station' }, { name: 'note', label: 'Note', kind: 'area', long: 300 },
            { name: 'full', kind: 'tick', label: 'The tank was filled to the top', hint: 'Kilometres to a litre are worked out between two full tanks.' }, f.tripId ? null : tags(f, set),
        ],
    })
    const leave = (t) => ask({ title: `${t.tripNo} leaves`, label: 'It has left', path: 'trips/leave', fixed: { id: t._id }, wide: false, first: { day: data.today }, fields: [day('Left on'), { name: 'km', label: 'Odometer reads', kind: 'number', need: true }] })
    const arrive = (t) => ask({ title: `${t.tripNo} is delivered`, label: 'Save the delivery', path: 'trips/arrive', fixed: { id: t._id }, folder: 'Trip proofs', collection: 'Trips', first: { day: data.today, tonnes: t.tonnes || '', photos: [] }, fields: [day('Delivered on'), { name: 'km', label: 'Odometer reads', kind: 'number', need: true, min: t.startKm, hint: `It read ${qty(t.startKm)} when it left.` }, { name: 'receivedBy', label: 'Received by', need: true }, { name: 'tonnes', label: 'Tonnes delivered', kind: 'number' }, { name: 'photos', label: 'Photos of the signed waybill', kind: 'photos', hint: 'Up to 5.' }] })
    const cash = (t) => ask({ title: `Give ${t.driverName} cash`, label: 'Save the cash given', path: 'trips/cash', fixed: { id: t._id }, wide: false, intro: t.allowance ? `The route allows ${naira(t.allowance)} for the driver.` : '', first: { day: data.today, amount: t.cash?.length ? '' : t.allowance || '' }, fields: [{ name: 'amount', label: 'Amount', kind: 'number', need: true }, { name: 'method', label: 'Paid from', kind: 'select', need: true, options: plainChoices(data.methods || []) }, day('Day')] })
    const settle = (t) => ask({
        title: `Settle the cash of ${t.tripNo}`, label: 'Settle it', path: 'trips/settle', fixed: { id: t._id }, first: { day: data.today, returned: '', costs: t.allowance ? [{ what: 'Driver’s allowance', amount: t.allowance }] : [] },
        fields: (f) => { const spent = f.costs.reduce((n, c) => n + (Number(c.amount) || 0), 0); const left = t.cashLeft.given - t.cashLeft.onFuel - spent - (Number(f.returned) || 0); return [day('Settled on'), { name: 'returned', label: 'Cash brought back', kind: 'number' }, Number(f.returned) > 0 ? { name: 'method', label: 'Put into', kind: 'select', need: true, options: plainChoices(data.methods || []) } : null, { name: 'costs', label: 'What the driver paid for', kind: 'lines', one: 'cost', add: 'Add a cost', hint: 'Such as tolls, loading or repairs on the road. Fuel is logged on its own.', cols: [{ name: 'what', label: 'What', need: true, long: 80, wide: true }, { name: 'amount', label: 'Amount', kind: 'number', need: true }] }, { name: 'sum', kind: 'node', node: <Section title='How it comes out' heads={['', ['Amount']]} rows={[['Given', t.cashLeft.given], ['Spent on fuel', -t.cashLeft.onFuel], ['Other costs', -spent], ['Brought back', -(Number(f.returned) || 0)], [left < 0 ? 'Owed to the driver' : 'Not accounted for', Math.abs(left)]].map(([k, v]) => ({ key: k, cells: [k, [naira(v)]] }))} /> }] },
    })
    const clear = (t) => ask({ title: `Clear the difference on ${t.tripNo}`, label: 'Clear it', path: 'trips/clear', fixed: { id: t._id }, wide: false, intro: t.cashLeft.left > 0 ? `${t.driverName} still has ${naira(t.cashLeft.left)}.` : `${t.driverName} is owed ${naira(-t.cashLeft.left)}.`, first: { how: 'paid', day: data.today }, fields: (f) => [{ name: 'how', label: 'What happens to it', kind: 'select', blank: false, options: [['paid', t.cashLeft.left > 0 ? 'The driver pays it back' : 'We pay the driver'], ['written off', 'It is written off as a trip cost']] }, f.how === 'paid' ? { name: 'method', label: t.cashLeft.left > 0 ? 'Paid into' : 'Paid from', kind: 'select', need: true, options: plainChoices(data.methods || []) } : whyField('Why it is written off'), day('Day')] })
    const unbilled = (data?.trips || []).filter((t) => t.status === 'delivered' && t.customerId && !t.billId && t.amount > 0)
    const billTrips = (first) => ask({
        title: 'Bill haulage', label: 'Post the invoice', path: 'bills/make', first: { customerId: first?.customerId || '', trips: first ? [first._id] : [], day: data.today }, body: ({ customerId, ...f }) => f,
        fields: (f) => { const mine = unbilled.filter((t) => t.customerId === f.customerId); return [{ name: 'customerId', label: 'Customer', kind: 'select', need: true, options: [...new Map(unbilled.map((t) => [t.customerId, t.customerName])).entries()], also: (v) => ({ trips: unbilled.filter((t) => t.customerId === v).map((t) => t._id) }) }, day('Invoice date'), { name: 'dueDays', label: 'Days to pay', kind: 'number', hint: 'Empty follows the customer’s terms.' }, { name: 'taxPercent', label: 'Tax, percent', kind: 'number', max: 100 }, { name: 'notes', label: 'Note on the invoice', kind: 'area' }, { name: 'trips', label: 'Trips', kind: 'many', options: mine.map((t) => [t._id, `${t.tripNo}, ${t.endDay}, ${t.routeName}, ${naira(t.amount)}`]) }, { name: 'sum', kind: 'node', node: <p>{`${naira(mine.filter((t) => f.trips.includes(t._id)).reduce((n, t) => n + t.amount, 0))} before tax.`}</p> }] },
        check: (f) => (f.trips.length ? '' : 'Choose the trips to bill.'),
    })
    const printWaybill = async (t) => {
        const done = await printPaper({ title: 'Waybill', no: t.waybillNo || t.tripNo, lines: [t.startDay], company: page.companyInfo, facts: [['Trip', t.tripNo], ['Customer', t.customerName], ['Route', t.routeName], ['Vehicle', `${t.vehicleName} (${t.plateNo})`], ['Driver', t.driverName], ['Delivery run', t.runNo], ['Delivered on', t.endDay], ['Received by', t.proof?.receivedBy]], tables: [{ title: 'Goods', heads: ['Cargo', ['Tonnes']], rows: [[t.cargo || 'As loaded', t.tonnes ? qty(t.tonnes) : '']] }], notes: [t.note], signatures: ['Loaded by', 'Driver', 'Received by'] })
        if (done) page.say('Waybill downloaded.')
    }

    const running = (data?.trips || []).filter((t) => t.status === 'on the road').length
    const cashState = (t) => (!t.cash?.length ? '-' : !t.settled ? <Tag tone='warn'>{`${naira(t.cashLeft.left)} out`}</Tag> : t.cashLeft.left ? <Tag tone='bad'>{`${naira(Math.abs(t.cashLeft.left))} ${t.cashLeft.left > 0 ? 'short' : 'owed'}`}</Tag> : 'Settled')
    const tabs = (d) => [
        {
            key: 'trips', label: `Trips${running ? ` (${running} on the road)` : ''}`, name: 'Trips', rows: d.trips, search: ['tripNo', 'vehicleName', 'plateNo', 'driverName', 'routeName', 'customerName', 'waybillNo', 'runNo'],
            show: [['', 'Every trip'], ...Object.entries(TRIP).map(([k, [w]]) => [k, w]), ['cash', 'Cash not settled'], ...(may.money ? [['bill', 'Not billed yet']] : [])], match: (t, show) => !show || (show === 'cash' ? t.cash?.length && (!t.settled || t.cashLeft.left) : show === 'bill' ? unbilled.includes(t) : t.status === show),
            heads: ['Trip', 'Vehicle', 'Driver', 'Route', 'Customer', 'Left', 'Delivered', ...(may.money ? [['Earned'], 'Invoice'] : []), 'Driver’s cash', 'State'],
            cells: (t) => [button('trip', t._id, t.tripNo), vehicleButton(t), button('driver', t.driverId, t.driverName), t.routeName, t.customerName || 'Our own goods', t.startDay, t.endDay || '-', ...(may.money ? [[t.amount ? naira(t.amount) : '-'], t.invoiceNo ? link('business-partners', { doc: t.invoiceNo }, t.invoiceNo) : '-'] : []), cashState(t), tagOf(TRIP, t.status)],
            nothing: 'Plan a trip once a vehicle, a driver and a route are added.', actions: <>{may.bill && unbilled.length ? <Button onClick={() => billTrips()}>{`Bill haulage (${unbilled.length})`}</Button> : null}{may.run ? <Button variant='primary' onClick={() => writeTrip()}><IoAdd /> Plan a trip</Button> : null}</>,
        },
        { key: 'fuel', label: 'Fuel', rows: d.fuel, search: ['fuelNo', 'vehicleName', 'plateNo', 'tripNo', 'station', 'driverName'], isVoid: (f) => f.status === 'taken back', show: [['', 'All fuel'], ...Object.entries(HOW)], match: (f, show) => !show || f.how === show, heads: ['Number', 'Vehicle', 'Trip', 'Day', ['Litres'], ['Cost'], ...(expected.show ? [[EXPECTED_LABEL]] : []), ['Odometer'], 'Paid', ''], cells: (f) => [button('fuel', f._id, f.fuelNo), vehicleButton(f), f.tripNo ? button('trip', f.tripId, f.tripNo) : '-', <Sub under={who(f.createdBy)}>{f.day}</Sub>, [<span>{qty(f.litres)}{f.full ? <span className='mp-sub'>Full tank</span> : null}</span>], [naira(f.cost)], ...(expected.show ? [[naira(expected.ref(f.fuelNo))]] : []), [f.km ? qty(f.km) : '-'], f.invoiceNo ? link('business-partners', { doc: f.invoiceNo }, f.invoiceNo) : f.method || HOW[f.how], f.status === 'posted' && f.how !== 'bill' && may.manage ? <Button small variant='quiet' onClick={() => ask(undoForm(`Take back ${f.fuelNo}`, 'fuel/void', f._id, d.today, 'Its cost is reversed, and fuel from our own store goes back into stock.'))}>It is wrong</Button> : f.backReason || ''], nothing: 'Log fuel to see what each vehicle burns.', actions: may.fuel ? <Button variant='primary' onClick={() => logFuel()}><IoAdd /> Log fuel</Button> : null },
        { key: 'vehicles', label: 'Vehicles', rows: d.vehicles, search: ['name', 'plateNo', 'assetNo', 'kind'], heads: ['Vehicle', 'Asset', 'Kind', ['Tonnes'], ['Km to a litre'], 'Next paper to run out', 'State'], cells: (v) => { const next = [...(v.documents || [])].filter((x) => x.expiryDay).sort((a, b) => a.expiryDay.localeCompare(b.expiryDay))[0]; return [button('vehicle', v._id, `${v.name} (${v.plateNo})`), link('assets', { asset: v.assetId }, v.assetNo), v.kind || '-', [v.tonnes ? qty(v.tonnes) : '-'], [v.kmPerLitre ? qty(Math.round(v.kmPerLitre * 100) / 100) : '-'], next ? <span>{`${next.name}, ${next.expiryDay}`}{next.expiryDay < d.today ? <> <Tag tone='bad'>Ran out</Tag></> : null}</span> : '-', onOff(v)] }, nothing: 'Add the assets that go on the road.', actions: may.manage ? <Button variant='primary' onClick={() => writeVehicle()}><IoAdd /> Add a vehicle</Button> : null },
        { key: 'drivers', label: 'Drivers', rows: d.drivers, search: ['name', 'employeeId', 'licenceNo', 'phone'], heads: ['Driver', 'Licence', 'Class', 'Runs out', 'Phone', 'State'], cells: (x) => [button('driver', x._id, nameAndId(x.name, x.employeeId)), x.licenceNo || '-', x.licenceClass || '-', <span>{x.expiryDay || '-'}{x.expiryDay && x.expiryDay < d.today ? <> <Tag tone='bad'>Ran out</Tag></> : null}</span>, x.phone || '-', onOff(x)], nothing: 'Drivers come from your employees.', actions: may.manage ? <Button variant='primary' onClick={() => writeDriver()}><IoAdd /> Add a driver</Button> : null },
        { key: 'routes', label: 'Routes and rates', rows: d.routes, search: ['name', 'from', 'to'], heads: ['Route', ['Kilometres'], ...(may.money ? ['Rate', 'Own rates'] : []), ['Driver’s allowance'], 'State'], cells: (r) => [may.manage ? <Open onClick={() => writeRoute(r)}>{r.name}</Open> : r.name, [r.km ? qty(r.km) : '-'], ...(may.money ? [basisWords(r), (r.customerRates || []).map((c) => `${c.customerName} ${naira(c.rate)}`).join(', ') || '-'] : []), [r.allowance ? naira(r.allowance) : '-'], onOff(r)], nothing: 'A route holds the distance, the rate and what the driver is allowed.', actions: may.manage ? <Button variant='primary' onClick={() => writeRoute()}><IoAdd /> Add a route</Button> : null },
        { key: 'expiry', label: `Papers running out${d.expiring.length ? ` (${d.expiring.length})` : ''}`, name: 'Papers running out', rows: d.expiring, search: ['who', 'what'], heads: ['Whose', 'Paper', 'Runs out', ['Days left']], cells: (x) => [button(x.kind, x.id, x.who), x.what, <span>{x.day}{x.late ? <> <Tag tone='bad'>Ran out</Tag></> : null}</span>, [x.days]], nothing: `Nothing runs out in the next ${d.settings.warnDays} days.`, actions: may.manage ? <Button onClick={() => ask({ title: 'When to be told', label: 'Save', path: 'settings/save', wide: false, first: { warnDays: d.settings.warnDays }, fields: [{ name: 'warnDays', label: 'Days before a paper runs out', kind: 'number', need: true, min: 1, max: 365, hint: 'People who manage the fleet are emailed once for each paper.' }] })}>Change when we are told</Button> : null },
        may.money ? { key: 'reports', label: 'Reports', body: <Reports page={page} kinds={reports} /> } : null,
    ]
    const money = ['earned', 'fuel', 'costs', 'profit'].map((k) => [{ earned: 'Earned', fuel: 'Fuel', costs: 'Other costs', profit: 'Profit' }[k], k, 'money'])
    const reports = {
        trips: { name: 'Profit by trip', rows: (a) => a.trips, totals: ['km', 'earned', 'fuel', 'costs', 'profit'], columns: [['Trip', 'tripNo', '', (r) => button('trip', r.id, r.tripNo)], ['Delivered', 'day'], ['Vehicle', 'vehicleName', '', vehicleButton], ['Driver', 'driverName'], ['Route', 'routeName'], ['Customer', 'customerName'], ['Kilometres', 'km', 'num'], ...money] },
        vehicles: { name: 'Profit by vehicle', note: 'Repairs come from Asset care', rows: (a) => a.vehicles, totals: ['trips', 'km', 'earned', 'fuel', 'costs', 'otherFuel', 'repairs', 'profit'], columns: [['Vehicle', 'name', '', (r) => button('vehicle', r.id, r.name)], ['Trips', 'trips', 'num'], ['Kilometres', 'km', 'num'], ['Km to a litre', 'kmPerLitre', 'num', (r) => (r.kmPerLitre ? qty(Math.round(r.kmPerLitre * 100) / 100) : '-')], ...money.slice(0, 3), ['Fuel outside trips', 'otherFuel', 'money'], ['Repairs', 'repairs', 'money'], money[3]] },
        routes: { name: 'Profit by route', rows: (a) => a.routes, totals: ['trips', 'km', 'earned', 'fuel', 'costs', 'profit'], columns: [['Route', 'name'], ['Trips', 'trips', 'num'], ['Kilometres', 'km', 'num'], ...money] },
        drivers: { name: 'Drivers and their cash', note: 'A difference above zero was not accounted for', rows: (a) => a.drivers, totals: ['trips', 'km', 'variance'], columns: [['Driver', 'name', '', (r) => button('driver', r.id, r.name)], ['Trips', 'trips', 'num'], ['Kilometres', 'km', 'num'], ['Cash difference', 'variance', 'money'], ['Profit of their trips', 'profit', 'money']] },
    }
    const panel = () => {
        if (at.kind === 'trip') {
            const fuel = data.fuel.filter((f) => f.tripId === open._id && f.status !== 'taken back')
            return (
                <Panel title={open.tripNo} subtitle={`${open.routeName}, ${open.vehicleName} (${open.plateNo})`} onClose={close} actions={<>
                    {may.run && ['planned', 'on the road'].includes(open.status) ? <Button className='ux-push' variant='danger' onClick={() => ask({ title: `Cancel ${open.tripNo}`, label: 'Cancel the trip', path: 'trips/cancel', fixed: { id: open._id }, danger: true, wide: false, intro: 'It stays in the list as cancelled.', fields: [whyField()] })}>Cancel it</Button> : null}
                    <Button onClick={() => printWaybill(open)}><IoDownloadOutline /> Waybill</Button>
                    {may.run && open.status === 'planned' ? <Button onClick={() => writeTrip(open)}>Change</Button> : null}
                    {may.fuel && ['on the road', 'delivered'].includes(open.status) ? <Button onClick={() => logFuel(open)}>Log fuel</Button> : null}
                    {may.run && ['planned', 'on the road'].includes(open.status) ? <Button onClick={() => cash(open)}>Give cash</Button> : null}
                    {may.run && open.cash?.length && !open.settled && open.status !== 'cancelled' ? <Button variant={open.status === 'delivered' ? 'primary' : 'secondary'} onClick={() => settle(open)}>Settle the cash</Button> : null}
                    {may.manage && open.settled && open.cash?.length && !open.clearedHow ? <Button onClick={() => ask(undoForm(`Open the settlement of ${open.tripNo}`, 'trips/reopen', open._id, data.today, 'Its entry is reversed so the costs can be entered again.'))}>Open the settlement</Button> : null}
                    {may.manage && open.settled && open.cashLeft.left ? <Button onClick={() => clear(open)}>Clear the difference</Button> : null}
                    {may.bill && unbilled.includes(open) ? <Button variant='primary' onClick={() => billTrips(open)}>Bill it</Button> : null}
                    {may.run && open.status === 'planned' ? <Button variant='primary' onClick={() => leave(open)}>It has left</Button> : null}
                    {may.run && open.status === 'on the road' ? <Button variant='primary' onClick={() => arrive(open)}>It is delivered</Button> : null}
                </>}>
                    <Facts rows={[['State', tagOf(TRIP, open.status)], ['Vehicle', vehicleButton(open)], ['Driver', button('driver', open.driverId, open.driverName)], ['Customer', open.customerName || 'Our own goods'], ['Cargo', open.cargo], ['Tonnes', open.tonnes ? qty(open.tonnes) : ''], ['Waybill number', open.waybillNo], ['Delivery run', open.runNo ? link('delivery-runs', { run: open.runNo }, open.runNo) : ''], ['Left', `${open.startDay}${open.startKm ? `, at ${qty(open.startKm)} km` : ''}`], ['Delivered', open.endDay ? `${open.endDay}, at ${qty(open.endKm)} km` : ''], ['Received by', open.proof?.receivedBy], ...(may.money ? [['Rate', open.customerId ? basisWords(open) : ''], ['Earned', open.amount ? naira(open.amount) : ''], ['Invoice', open.invoiceNo ? link('business-partners', { doc: open.invoiceNo }, open.invoiceNo) : '']] : []), ['Cost lines', costs.words(open.costLines)], ['Note', open.note]]} />
                    {open.cash?.length ? <Section title='The driver’s cash' heads={['', 'Day', ['Amount']]} rows={[...open.cash.map((c, i) => ({ key: `c${i}`, cells: [`Given, from ${c.method}`, c.day, [naira(c.amount)]] })), ...(open.cashLeft.onFuel ? [{ key: 'f', cells: ['Spent on fuel', '', [naira(-open.cashLeft.onFuel)]] }] : []), ...(open.costs || []).map((c, i) => ({ key: `x${i}`, cells: [c.what, '', [naira(-c.amount)]] })), ...(open.returned ? [{ key: 'r', cells: ['Brought back', '', [naira(-open.returned)]] }] : []), ...(open.clearedHow ? [{ key: 'z', cells: [`Difference ${open.clearedHow}`, '', [naira(-open.cleared)]] }] : []), { key: 'l', cells: [<strong>{open.cashLeft.left < 0 ? 'Owed to the driver' : 'Left with the driver'}</strong>, '', [<strong>{naira(Math.abs(open.cashLeft.left))}</strong>]] }]} /> : null}
                    {fuel.length ? <Section title='Fuel' heads={['Number', 'Day', ['Litres'], ['Cost'], 'Paid']} rows={fuel.map((f) => ({ key: f._id, cells: [button('fuel', f._id, f.fuelNo), f.day, [qty(f.litres)], [naira(f.cost)], HOW[f.how]] }))} /> : null}
                    {open.proof?.photos?.length ? <section className='mp-section'><h3 className='ux-section'>Photos</h3>{open.proof.photos.map((id, i) => <a key={id} href={fileSrc?.(id)} target='_blank' rel='noopener noreferrer'><img className='mp-proof' src={fileSrc?.(id)} alt={`${open.tripNo}, ${i + 1}`} /></a>)}</section> : null}
                    <History steps={open.history} who={who} />
                </Panel>
            )
        }
        if (at.kind === 'fuel') return <Panel title={open.fuelNo} subtitle={`${open.vehicleName} (${open.plateNo})`} onClose={close}><Facts rows={[['Day', open.day], ['Recorded', `${timeOf(open.createdAt)}, ${who(open.createdBy)}`], ['Vehicle', vehicleButton(open)], ['Trip', open.tripId ? button('trip', open.tripId, open.tripNo) : ''], ['Driver', open.driverName], ['Litres', `${qty(open.litres)}${open.full ? ', a full tank' : ''}`], ['Cost', naira(open.cost)], [EXPECTED_LABEL, expected.ref(open.fuelNo) ? naira(expected.ref(open.fuelNo)) : ''], ['Odometer', open.km ? `${qty(open.km)} km` : ''], ['Paid', HOW[open.how]], ['From', open.method || open.location], ['Bill', open.invoiceNo ? link('business-partners', { doc: open.invoiceNo }, open.invoiceNo) : ''], ['Station', open.station], ['Taken back', open.backDay ? `${open.backDay}. ${open.backReason}` : ''], ['Note', open.note]]} /></Panel>
        const trips = data.trips.filter((t) => (at.kind === 'vehicle' ? t.vehicleId : t.driverId) === open._id).slice(0, 20)
        const tripRows = <Section title='Latest trips' heads={['Trip', 'Route', 'Left', 'State']} rows={trips.map((t) => ({ key: t._id, cells: [button('trip', t._id, t.tripNo), t.routeName, t.startDay, tagOf(TRIP, t.status)] }))}>{trips.length ? null : <p className='ux-note'>None yet.</p>}</Section>
        if (at.kind === 'vehicle') return (
            <Panel title={`${open.name} (${open.plateNo})`} subtitle={open.kind} onClose={close} actions={<>{may.manage ? <Button onClick={() => writeVehicle(open)}>Change</Button> : null}{may.fuel ? <Button onClick={() => logFuel({ vehicleId: open._id, _id: '' })}>Log fuel</Button> : null}</>}>
                <Facts rows={[['State', onOff(open)], ['Asset', link('assets', { asset: open.assetId }, open.assetNo)], ['Service and repairs', link('asset-care', { asset: open.assetNo }, 'See them in Asset care')], ['Tonnes', open.tonnes ? qty(open.tonnes) : ''], ['Tank', open.tankLitres ? `${qty(open.tankLitres)} litres` : ''], ['Km to a litre', open.kmPerLitre ? qty(Math.round(open.kmPerLitre * 100) / 100) : 'Known after two full tanks'], ['Notes', open.notes]]} />
                <Section title='Papers' heads={['Paper', 'Number', 'Runs out']} rows={(open.documents || []).map((x) => ({ key: x.id, cells: [x.name, x.number || '-', <span>{x.expiryDay || '-'}{x.expiryDay && x.expiryDay < data.today ? <> <Tag tone='bad'>Ran out</Tag></> : null}</span>] }))}>{open.documents?.length ? null : <p className='ux-note'>None listed.</p>}</Section>
                {tripRows}<History steps={open.history} who={who} />
            </Panel>
        )
        return (
            <Panel title={nameAndId(open.name, open.employeeId)} subtitle='Driver' onClose={close} actions={may.manage ? <Button onClick={() => writeDriver(open)}>Change</Button> : null}>
                <Facts rows={[['State', open.status === 'active' ? 'Drives for us' : 'Not driving'], ['Employee', link('employees', { person: open.employeeId }, nameAndId(open.name, open.employeeId))], ['Licence', open.licenceNo], ['Class', open.licenceClass], ['Runs out', open.expiryDay], ['Phone', open.phone]]} />
                {tripRows}<History steps={open.history} who={who} />
            </Panel>
        )
    }
    return (
        <ModuleTabs page={page} title='Fleet and haulage' description='Vehicles, drivers and their papers, trips and the cash drivers carry, fuel, and what each trip earns.' tabs={tabs} first='trips' from={from} back={back}>
            {open ? panel() : null}
            {form}
        </ModuleTabs>
    )
}

export default withPlace(Fleet)
