import { useContext, useEffect, useMemo, useState } from 'react'
import { IoAdd, IoTrash } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Check, Empty, Field, Paged } from '../Shared/ui/kit'

const blankAddress = () => ({ id: `address-${Date.now()}-${Math.floor(Math.random() * 10000)}`, label: '', address: '', phone: '', email: '', branches: [], locations: [] })

const sameText = (value) => String(value ?? '').trim().toLowerCase()

// Ticks for the branches or locations the app knows about, and a box for any
// code it does not, such as one from another Business Central connection. A
// code already linked always shows, whether or not it is known.
const LinkPicker = ({ label, known, linked, onChange }) => {
    const [typed, setTyped] = useState('')
    const shown = [...known]
    linked.forEach((value) => { if (!shown.some((entry) => sameText(entry.value) === sameText(value))) shown.push({ value, label: value }) })
    const toggle = (value) => onChange(linked.some((entry) => sameText(entry) === sameText(value))
        ? linked.filter((entry) => sameText(entry) !== sameText(value))
        : [...linked, value])
    const addTyped = () => {
        const value = typed.trim()
        if (value && !linked.some((entry) => sameText(entry) === sameText(value))) onChange([...linked, value])
        setTyped('')
    }
    return (
        <div className='settings-address-links'>
            <h5 className='ux-label'>{label}</h5>
            <div className='ux-checks'>
                {shown.map((entry) => (
                    <Check key={entry.value} label={entry.label} checked={linked.some((value) => sameText(value) === sameText(entry.value))} onChange={() => toggle(entry.value)} />
                ))}
            </div>
            <input
                className='ux-input settings-short'
                aria-label={`Add a code to ${label}`}
                placeholder='Type a code and press Enter'
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                onBlur={addTyped}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTyped() } }}
            />
        </div>
    )
}

const ReportAddresses = ({ saved, onSaved }) => {
    const { fetchServer, server, company, wrhs, centralCompany, refreshCentralCompany, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const [addresses, setAddresses] = useState(saved || [])
    const [show, setShow] = useState(null) // the address to bring into view
    const [saving, setSaving] = useState(false)
    const [bcLookups, setBcLookups] = useState({ locations: [], branches: [] })

    useEffect(() => { setAddresses(saved || []) }, [saved])

    // A workspace without the Business Central module is not asked, since the
    // server would only refuse. Its locations are the warehouses set up here.
    const hasBc = !Array.isArray(centralCompany?.enabledModules) || centralCompany.enabledModules.includes('business-central')
    useEffect(() => {
        if (!hasBc) return undefined
        let active = true
        Promise.resolve(fetchServer('GET', undefined, 'bc/lookups', server))
            .then((response) => {
                if (active && response?.lookups) setBcLookups({ locations: response.lookups.locations || [], branches: response.lookups.branches || [] })
            })
            .catch(() => { /* no connection yet: codes can still be typed */ })
        return () => { active = false }
    }, [hasBc, fetchServer, server])

    const knownLocations = useMemo(() => {
        const list = [...(bcLookups.locations || []).map((entry) => ({ value: entry.value, label: entry.label || entry.value }))]
        ;(wrhs || []).forEach((wrh) => { if (wrh.name && !list.some((entry) => sameText(entry.value) === sameText(wrh.name))) list.push({ value: wrh.name, label: wrh.name }) })
        return list
    }, [bcLookups, wrhs])
    const knownBranches = useMemo(() => (bcLookups.branches || []).map((entry) => ({ value: entry.value, label: entry.label || entry.value })), [bcLookups])

    const change = (id, changes) => setAddresses((list) => list.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)))

    const say = (kind, message, time) => { setAlertState(kind); setAlert(message); setAlertTimeout(time) }

    // One branch or location on two addresses could not be settled without
    // asking, which defeats the link, so it is stopped here. `index` is the
    // address at fault, which may be on another page.
    const problemIn = (list) => {
        const blank = list.findIndex((entry) => !entry.label.trim() || !entry.address.trim())
        if (blank >= 0) return { index: blank, text: 'Every address needs a name and the address itself.' }
        for (const [field, word] of [['branches', 'Branch'], ['locations', 'Location']]) {
            const seen = new Map()
            for (const entry of list) {
                for (const value of entry[field] || []) {
                    const key = sameText(value)
                    if (seen.has(key)) return { index: list.indexOf(entry), text: `${word} ${value} is linked to both ${seen.get(key)} and ${entry.label}. Keep it on one.` }
                    seen.set(key, entry.label)
                }
            }
        }
        return null
    }

    const save = async () => {
        const problem = problemIn(addresses)
        if (problem) { setShow({ index: problem.index }); return say('error', problem.text, 5000) }
        setSaving(true)
        try {
            const response = await fetchServer('POST', { prop: [{ db: company }, { reportAddresses: addresses }] }, 'updateDBProfileDoc', server)
            if (!response || response.err || response.mess) throw new Error(response?.mess || 'The addresses could not be saved.')
            onSaved(addresses)
            await refreshCentralCompany()
            say('success', 'Report addresses saved.', 2000)
        } catch (failure) {
            say('error', failure.message, 4000)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Card
            title='Report Addresses'
            description='Add each address once and link it to its branches and locations. A report filtered to a linked branch or location prints that address. Any other report asks which one to print, with the company address above also on the list.'
            footer={(
                <>
                    <Button className='ux-push' onClick={() => setAddresses((list) => [...list, blankAddress()])}><IoAdd /> Add Address</Button>
                    <Button variant='primary' disabled={saving} onClick={save}>{saving ? 'Saving...' : 'Save Report Addresses'}</Button>
                </>
            )}
        >
            {addresses.length ? <Paged rows={addresses} label='report addresses' size={5} show={show} followNew>{(shown) => shown.map((entry) => (
                <div key={entry.id} className='settings-address'>
                    <div className='ux-block-head'>
                        <h4 className='ux-section'>{entry.label || 'New address'}</h4>
                        <Button small variant='danger' onClick={() => setAddresses((list) => list.filter((other) => other.id !== entry.id))}><IoTrash /> Remove {entry.label || 'this address'}</Button>
                    </div>
                    <div className='ux-grid'>
                        <Field label='Name'><input placeholder='Transamadi Depot' value={entry.label} onChange={(event) => change(entry.id, { label: event.target.value })} /></Field>
                        <Field label='Address'><input value={entry.address} onChange={(event) => change(entry.id, { address: event.target.value })} /></Field>
                        <Field label='Phone' hint='Leave blank to use the company phone.'><input value={entry.phone || ''} onChange={(event) => change(entry.id, { phone: event.target.value })} /></Field>
                        <Field label='Email' hint='Leave blank to use the company email.'><input value={entry.email || ''} onChange={(event) => change(entry.id, { email: event.target.value })} /></Field>
                    </div>
                    <LinkPicker label='Branches using this address' known={knownBranches} linked={entry.branches || []} onChange={(branches) => change(entry.id, { branches })} />
                    <LinkPicker label='Locations using this address' known={knownLocations} linked={entry.locations || []} onChange={(locations) => change(entry.id, { locations })} />
                </div>
            ))}</Paged> : <Empty>No report addresses yet. Reports print the company address.</Empty>}
        </Card>
    )
}

export default ReportAddresses
