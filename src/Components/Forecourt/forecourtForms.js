import { IoAdd } from 'react-icons/io5'
import { Button, Check, Field, Notice } from '../Shared/ui/kit'

// The forms of the Forecourt page. The page owns the values and the sending;
// the server checks every figure again (wageserver Forecourt/forecourt.js).

export const litres = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 })
export const naira = (n) => `₦${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const timeOf = (at) => (at ? new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '-')

/** One meter reading per nozzle, with how far each has moved. */
export const Readings = ({ nozzles, value = {}, onChange }) => nozzles.map((n) => {
    const given = value[n._id] || {}
    const reading = given.reading
    const typed = reading !== undefined && reading !== ''
    const below = typed && Number(reading) < n.reading
    const moved = below ? (n.meterMax && given.rolledOver ? n.meterMax - n.reading + Number(reading) : null) : Number(reading) - n.reading
    return (
        <div key={n._id} className='fc-reading'>
            <Field label={`Meter of ${n.name}`} hint={`${n.productName ? `${n.productName}. ` : ''}Last read ${litres(n.reading)}.${typed && moved !== null ? ` ${litres(moved)} litres since.` : ''}${below && moved === null ? ' That is below the last reading.' : ''}`}>
                <input type='number' inputMode='decimal' min='0' step='any' required value={reading ?? ''} onChange={(e) => onChange({ ...value, [n._id]: { ...given, reading: e.target.value } })} />
            </Field>
            {below && n.meterMax ? <Check label={`Rolled over past ${litres(n.meterMax)}`} checked={!!given.rolledOver} onChange={(e) => onChange({ ...value, [n._id]: { ...given, rolledOver: e.target.checked } })} /> : null}
        </div>
    )
})
export const readingsOf = (value = {}) => Object.entries(value).filter(([, v]) => v.reading !== undefined && v.reading !== '').map(([nozzleId, v]) => ({ nozzleId, reading: Number(v.reading), rolledOver: !!v.rolledOver }))

const Pick = ({ label, hint, value, onChange, options, empty = 'Choose', required = true, disabled }) => (
    <Field label={label} hint={hint}>
        <select value={value ?? ''} required={required} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
            <option value=''>{empty}</option>
            {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
    </Field>
)
const Text = ({ label, hint, value, onChange, required = false, ...rest }) => <Field label={label} hint={hint}><input value={value ?? ''} required={required} maxLength={300} onChange={(e) => onChange(e.target.value)} {...rest} /></Field>
const Num = (props) => <Text type='number' inputMode='decimal' min='0' step='any' {...props} />

/** The dip of a tank, by its table or straight in litres, with the meters selling from it. */
const DipFields = ({ form, set, tank, nozzles }) => {
    if (!tank) return null
    const selling = nozzles.filter((n) => n.tankId === tank._id && n.openShiftId)
    return (
        <>
            {tank.table?.length
                ? <Num label='Dip' hint={`The table of ${tank.name} runs from ${tank.table[0].dip} to ${tank.table[tank.table.length - 1].dip}.`} value={form.dip} required onChange={(dip) => set({ dip })} />
                : <Num label='Litres in the tank' hint='This tank has no calibration table, so enter the litres.' value={form.litresNow} required onChange={(litresNow) => set({ litresNow })} />}
            {selling.length ? (
                <fieldset className='fc-fieldset'>
                    <legend>Meters selling from this tank now</legend>
                    <Readings nozzles={selling} value={form.readings} onChange={(readings) => set({ readings })} />
                </fieldset>
            ) : null}
        </>
    )
}
export const dipBody = (form) => ({ dip: form.dip === undefined || form.dip === '' ? undefined : Number(form.dip), litres: form.litresNow === undefined || form.litresNow === '' ? undefined : Number(form.litresNow), readings: readingsOf(form.readings) })

/**
 * Every dialog of the page: title, submit label, what it sends and its
 * fields. data is the page's overview.
 */
export const FORMS = {
    openShift: {
        title: () => 'Open a shift', submit: 'Open shift', path: 'shifts/open',
        body: (f, data) => {
            const session = data.sessions.find((s) => `${s.employee}|${s.start}` === f.session)
            return { employee: session?.employee, sessionStart: session?.start, reason: f.reason, nozzles: readingsOf(Object.fromEntries((f.nozzleIds || []).map((id) => [id, f.readings?.[id] || {}]))) }
        },
        Fields: ({ form, set, data, who }) => {
            const free = data.nozzles.filter((n) => n.active && !n.openShiftId)
            const chosen = free.filter((n) => (form.nozzleIds || []).includes(n._id))
            return (
                <>
                    <Pick label='Attendant' hint='People with a POS session open now. They start it at the till first.' value={form.session} onChange={(session) => set({ session })} options={data.sessions.map((s) => [`${s.employee}|${s.start}`, `${who(s.employee)}, ${s.wrh || 'no place'}, since ${timeOf(s.start)}`])} />
                    <fieldset className='fc-fieldset'>
                        <legend>Nozzles they sell from</legend>
                        {free.map((n) => <Check key={n._id} label={`${n.name}, ${n.productName}`} checked={(form.nozzleIds || []).includes(n._id)} onChange={(e) => set({ nozzleIds: e.target.checked ? [...(form.nozzleIds || []), n._id] : form.nozzleIds.filter((id) => id !== n._id), readings: e.target.checked ? { ...form.readings, [n._id]: { reading: String(n.reading) } } : form.readings })} />)}
                        {!free.length ? <p className='ux-note'>Every nozzle in use is on an open shift.</p> : null}
                    </fieldset>
                    <Readings nozzles={chosen} value={form.readings} onChange={(readings) => set({ readings })} />
                    {chosen.some((n) => Number(form.readings?.[n._id]?.reading) > n.reading) ? <Text label='Why the meter moved' hint='Litres went through with no shift open. Only someone with Set up Forecourt can open it.' value={form.reason} onChange={(reason) => set({ reason })} /> : null}
                </>
            )
        },
    },
    closeShift: {
        title: (f) => `Close ${f.shift.shiftNo}`, submit: 'Close shift', path: 'shifts/close', body: (f) => ({ shiftId: f.shift._id, readings: readingsOf(f.readings) }),
        Fields: ({ form, set, data }) => (
            <>
                <p className='ux-note'>Record any pump test before closing. Tests come off the litres sold.</p>
                <Readings nozzles={data.nozzles.filter((n) => form.shift.lines.some((l) => l.nozzleId === n._id))} value={form.readings} onChange={(readings) => set({ readings })} />
            </>
        ),
    },
    test: {
        title: (f) => `Pump test on ${f.shift.shiftNo}`, submit: 'Record test', path: 'shifts/test', body: (f) => ({ shiftId: f.shift._id, nozzleId: f.nozzleId, litres: Number(f.litres), note: f.note }),
        Fields: ({ form, set }) => (
            <>
                <Pick label='Nozzle' value={form.nozzleId} onChange={(nozzleId) => set({ nozzleId })} options={form.shift.lines.map((l) => [l.nozzleId, `${l.nozzleName}, ${l.productName}`])} />
                <Num label='Litres poured back in the tank' value={form.litres} required onChange={(v) => set({ litres: v })} />
                <Text label='What the test was for' value={form.note} required onChange={(note) => set({ note })} />
            </>
        ),
    },
    correct: {
        title: (f) => `Correct a closing reading of ${f.shift.shiftNo}`, submit: 'Correct reading', path: 'shifts/correct', body: (f) => ({ shiftId: f.shift._id, nozzleId: f.nozzleId, reading: Number(f.reading), reason: f.reason }),
        Fields: ({ form, set }) => (
            <>
                <p className='ux-note'>The old reading stays on the shift's history. Once the nozzle is read again or the tank is dipped, the reading can no longer change.</p>
                <Pick label='Nozzle' value={form.nozzleId} onChange={(nozzleId) => set({ nozzleId })} options={form.shift.lines.map((l) => [l.nozzleId, `${l.nozzleName}, closed at ${litres(l.closing)}`])} />
                <Num label='The right reading' value={form.reading} required onChange={(reading) => set({ reading })} />
                <Text label='What was wrong' value={form.reason} required onChange={(reason) => set({ reason })} />
            </>
        ),
    },
    dip: {
        title: () => 'Record a dip', submit: 'Save dip', path: 'dips/save', body: (f) => ({ tankId: f.tankId, note: f.note, ...dipBody(f) }),
        Fields: ({ form, set, data }) => (
            <>
                <Pick label='Tank' value={form.tankId} onChange={(tankId) => set({ tankId, readings: {} })} options={data.tanks.filter((t) => t.active).map((t) => [t._id, `${t.name}, ${t.productName}`])} />
                <DipFields form={form} set={set} tank={data.tanks.find((t) => t._id === form.tankId)} nozzles={data.nozzles} />
                <Text label='Note' value={form.note} onChange={(note) => set({ note })} />
            </>
        ),
    },
    startDelivery: {
        title: () => 'Start a delivery', submit: 'Save first dip', path: 'deliveries/start', body: (f) => ({ tankId: f.tankId, truck: f.truck, waybill: f.waybill, ...dipBody(f) }),
        Fields: ({ form, set, data }) => (
            <>
                <Pick label='Tank' value={form.tankId} onChange={(tankId) => set({ tankId, readings: {} })} options={data.tanks.filter((t) => t.active).map((t) => [t._id, `${t.name}, ${t.productName}`])} />
                <DipFields form={form} set={set} tank={data.tanks.find((t) => t._id === form.tankId)} nozzles={data.nozzles} />
                <Text label='Truck' value={form.truck} onChange={(truck) => set({ truck })} />
                <Text label='Waybill number' value={form.waybill} onChange={(waybill) => set({ waybill })} />
            </>
        ),
    },
    finishDelivery: {
        title: (f) => `Finish ${f.delivery.deliveryNo}`, submit: 'Save second dip', path: 'deliveries/finish',
        body: (f) => ({ id: f.delivery._id, ...dipBody(f), ...(f.purchaseNo ? { purchaseNo: f.purchaseNo.trim(), litres: Number(f.delivered) } : {}) }),
        Fields: ({ form, set, data }) => (
            <>
                <p className='ux-note'>{`${form.delivery.tankName} held ${litres(form.delivery.before.litres)} litres before.`}</p>
                <DipFields form={form} set={set} tank={data.tanks.find((t) => t._id === form.delivery.tankId)} nozzles={data.nozzles} />
                <Text label='Purchase number' hint='Leave it empty if the goods are not received in Purchase yet, and link it later.' value={form.purchaseNo} onChange={(purchaseNo) => set({ purchaseNo })} />
                {form.purchaseNo ? <Num label='Litres of it in this tank' value={form.delivered} required onChange={(delivered) => set({ delivered })} /> : null}
            </>
        ),
    },
    linkDelivery: {
        title: (f) => `Link ${f.delivery.deliveryNo} to its purchase`, submit: 'Link purchase', path: 'deliveries/link', body: (f) => ({ id: f.delivery._id, purchaseNo: (f.purchaseNo || '').trim(), litres: Number(f.delivered) }),
        Fields: ({ form, set }) => (
            <>
                <p className='ux-note'>{`The dips show ${litres(form.delivery.measured)} litres. One purchase can be split over several tanks.`}</p>
                <Text label='Purchase number' value={form.purchaseNo} required onChange={(purchaseNo) => set({ purchaseNo })} />
                <Num label='Litres of it in this tank' value={form.delivered} required onChange={(delivered) => set({ delivered })} />
            </>
        ),
    },
    cancelDelivery: {
        title: (f) => `Cancel ${f.delivery.deliveryNo}`, submit: 'Cancel delivery', path: 'deliveries/cancel', body: (f) => ({ id: f.delivery._id, reason: f.reason }),
        Fields: ({ form, set }) => <Text label='Why' hint='It stays on record as cancelled.' value={form.reason} required onChange={(reason) => set({ reason })} />,
    },
    price: {
        title: () => 'Change a fuel price', submit: 'Change price now', path: 'prices/change', body: (f) => ({ productId: f.productId, price: Number(f.price), note: f.note, readings: readingsOf(f.readings) }),
        Fields: ({ form, set, data }) => {
            const fuels = [...new Map(data.nozzles.map((n) => [n.productId, n])).values()]
            const selling = data.nozzles.filter((n) => n.productId === form.productId && n.openShiftId)
            return (
                <>
                    <Pick label='Fuel' value={form.productId} onChange={(productId) => set({ productId, readings: {} })} options={fuels.map((n) => [n.productId, `${n.productName} (${n.productId}), now ${naira(data.tanks.find((t) => t.productId === n.productId)?.price)}`])} />
                    <Num label='New price a litre' value={form.price} required onChange={(price) => set({ price })} />
                    {selling.length ? (
                        <fieldset className='fc-fieldset'>
                            <legend>Read these meters at the change</legend>
                            <Readings nozzles={selling} value={form.readings} onChange={(readings) => set({ readings })} />
                        </fieldset>
                    ) : null}
                    <Text label='Note' value={form.note} onChange={(note) => set({ note })} />
                </>
            )
        },
    },
    recon: {
        title: (f) => `Reconcile ${f.tankName}`, submit: 'Send for approval', path: 'recons/send', body: (f) => ({ closingDipId: f.closingDipId, reason: f.reason }),
        Fields: ({ form, set }) => {
            const p = form.preview
            return (
                <>
                    <dl className='fc-facts'>
                        <div><dt>{`Opening dip, ${p.openingDip.day}`}</dt><dd>{litres(p.opening)}</dd></div>
                        <div><dt>{`Deliveries${p.deliveries.length ? `, ${p.deliveries.map((d) => d.purchaseNo).join(', ')}` : ''}`}</dt><dd>{litres(p.delivered)}</dd></div>
                        <div><dt>Sold by the meters, tests put back</dt><dd>{litres(p.sales)}</dd></div>
                        <div><dt>Should hold</dt><dd>{litres(p.expected)}</dd></div>
                        <div><dt>{`Closing dip, ${p.closingDip.day}`}</dt><dd>{litres(p.closing)}</dd></div>
                        <div><dt>{p.variance < 0 ? 'Lost' : 'Gained'}</dt><dd><strong>{litres(Math.abs(p.variance))}</strong></dd></div>
                    </dl>
                    {p.within ? null : <Notice tone='warn' title='Outside the tolerance'>{`The tolerance here is ${litres(p.tolerance)} litres. Say what explains the difference.`}</Notice>}
                    <Text label='What explains it' value={form.reason} required={!p.within} onChange={(reason) => set({ reason })} />
                </>
            )
        },
    },
    decide: {
        title: (f) => `${f.approve ? 'Approve' : 'Turn down'} ${f.recon.reconNo}`, submit: 'Save decision', path: 'recons/decide', body: (f) => ({ id: f.recon._id, approve: f.approve, note: f.note }),
        Fields: ({ form, set }) => (
            <>
                <p className='ux-note'>{form.approve ? `At the final rank, ${litres(Math.abs(form.recon.variance))} litres ${form.recon.variance < 0 ? 'leave' : 'go into'} stock at ${form.recon.location} and the entry is posted.` : 'The tank can then be reconciled again from the same opening dip.'}</p>
                <Text label={form.approve ? 'Note' : 'Why'} value={form.note} required={!form.approve} onChange={(note) => set({ note })} />
            </>
        ),
    },
    tank: {
        title: (f) => (f.id ? `Change ${f.was}` : 'Add a tank'), submit: 'Save tank', path: 'tanks/save',
        body: (f) => ({ id: f.id, name: f.name, productId: f.productId, location: f.location, capacity: Number(f.capacity), active: f.active, table: (f.tableText || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [dip, l2] = l.split(/[\s,;]+/); return { dip: dip === undefined ? NaN : Number(dip), litres: l2 === undefined ? NaN : Number(l2) } }) }),
        Fields: ({ form, set, data }) => (
            <>
                <Text label='Name' value={form.name} required maxLength={60} onChange={(name) => set({ name })} />
                <Pick label='Product' hint='Its stock unit must be the litre.' value={form.productId} onChange={(productId) => set({ productId })} options={data.products.map((p) => [p.productId, `${p.name} (${p.productId})`])} />
                <Pick label='Place in Inventory' hint='The place the till sells this fuel from.' value={form.location} onChange={(location) => set({ location })} options={data.places.map((p) => [p, p])} />
                <Num label='Capacity in litres' value={form.capacity} required onChange={(capacity) => set({ capacity })} />
                <Field label='Calibration table' hint='One row a line: the dip, then its litres. A dip between two rows is worked out from them. Leave it empty to enter litres directly.'>
                    <textarea rows={6} value={form.tableText || ''} onChange={(e) => set({ tableText: e.target.value })} placeholder={'0 0\n10 850\n20 1900'} />
                </Field>
                {form.id ? <Check label='In use' checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> : null}
            </>
        ),
    },
    pump: {
        title: (f) => (f.id ? `Change ${f.was}` : 'Add a pump'), submit: 'Save pump', path: 'pumps/save', body: (f) => ({ id: f.id, name: f.name, active: f.active }),
        Fields: ({ form, set }) => (
            <>
                <Text label='Name' value={form.name} required maxLength={60} onChange={(name) => set({ name })} />
                {form.id ? <Check label='In use' checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> : null}
            </>
        ),
    },
    nozzle: {
        title: (f) => (f.id ? `Change ${f.was}` : 'Add a nozzle'), submit: 'Save nozzle', path: 'nozzles/save',
        body: (f) => ({ id: f.id, name: f.name, pumpId: f.pumpId, tankId: f.tankId, reading: f.reading === '' || f.reading === undefined ? undefined : Number(f.reading), meterMax: f.meterMax, active: f.active }),
        Fields: ({ form, set, data }) => (
            <>
                <Text label='Name' value={form.name} required maxLength={60} onChange={(name) => set({ name })} />
                {form.id ? <p className='ux-note'>A nozzle keeps its pump and tank. If it moves, stop it and add another.</p> : (
                    <>
                        <Pick label='Pump' value={form.pumpId} onChange={(pumpId) => set({ pumpId })} options={data.pumps.filter((p) => p.active).map((p) => [p._id, p.name])} />
                        <Pick label='Tank' hint='It sells what the tank holds.' value={form.tankId} onChange={(tankId) => set({ tankId })} options={data.tanks.filter((t) => t.active).map((t) => [t._id, `${t.name}, ${t.productName}`])} />
                        <Num label='What the meter reads now' value={form.reading} required onChange={(reading) => set({ reading })} />
                    </>
                )}
                <Num label='Highest number the meter shows' hint='Such as 999999.99. After it the meter starts from 0. Leave empty if you do not know.' value={form.meterMax} onChange={(meterMax) => set({ meterMax })} />
                {form.id ? <Check label='In use' checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> : null}
            </>
        ),
    },
    meter: {
        title: (f) => `Set the meter of ${f.nozzle.name}`, submit: 'Set meter', path: 'nozzles/meter', body: (f) => ({ id: f.nozzle._id, reading: Number(f.reading), reason: f.reason }),
        Fields: ({ form, set }) => (
            <>
                <p className='ux-note'>{`For a meter that was replaced or reset. It reads ${litres(form.nozzle.reading)} here now, and no litres are counted for the change.`}</p>
                <Num label='What the meter reads now' value={form.reading} required onChange={(reading) => set({ reading })} />
                <Text label='Why' value={form.reason} required onChange={(reason) => set({ reason })} />
            </>
        ),
    },
    tolerance: {
        title: () => 'Wet stock tolerance', submit: 'Save tolerance', path: 'settings/save', body: (f) => ({ tolerancePct: Number(f.tolerancePct), toleranceLitres: Number(f.toleranceLitres) }),
        Fields: ({ form, set }) => (
            <>
                <Num label='Percent of the litres sold' value={form.tolerancePct} required onChange={(tolerancePct) => set({ tolerancePct })} />
                <Num label='At least this many litres' value={form.toleranceLitres} required onChange={(toleranceLitres) => set({ toleranceLitres })} />
            </>
        ),
    },
    vehicle: {
        title: (f) => (f.id ? `Change ${f.was}` : 'Add a vehicle'), submit: 'Save vehicle', path: 'fleet/save',
        body: (f) => ({ id: f.id, plate: f.plate, folioId: f.folioId, monthlyLimit: f.monthlyLimit, active: f.active, drivers: (f.driversText || '').split('\n').map((d) => d.trim()).filter(Boolean) }),
        Fields: ({ form, set, fleet }) => (
            <>
                <Text label='Plate number' value={form.plate} required maxLength={20} onChange={(plate) => set({ plate })} />
                <Pick label='Account' hint='An open folio. Open the customer a folio in Folios first.' value={form.folioId} onChange={(folioId) => set({ folioId })} options={(fleet?.folios || []).map((f) => [f._id, `${f.holderName} (${f.folioNo})`])} />
                <Num label='Limit a month in naira' hint='Leave empty for no limit. The folio keeps its own limit as well.' value={form.monthlyLimit} onChange={(monthlyLimit) => set({ monthlyLimit })} />
                <Field label='Drivers' hint='One a line. When there are any, the till asks which of them it is.'><textarea rows={4} value={form.driversText || ''} onChange={(e) => set({ driversText: e.target.value })} /></Field>
                {form.id ? <Check label='May fill up' checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> : null}
            </>
        ),
    },
}

export const AddButton = ({ children, ...rest }) => <Button variant='primary' {...rest}><IoAdd /> {children}</Button>
