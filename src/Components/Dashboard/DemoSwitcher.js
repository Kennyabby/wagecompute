import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { IoSwapHorizontal } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Dialog, LoadFailed, Loading, Notice, SearchBox, Tag } from '../Shared/ui/kit'

const CHECK_MS = 2500
const GROUPS = [['retail', 'Shops and trade'], ['hospitality', 'Service and hospitality'], ['industrial', 'Making, building and moving'], ['care', 'Care and community']]
const BUSY = ['filling', 'waiting']

/** The address of a sample workspace, on this computer or on the live site. */
export const addressOf = ({ protocol, hostname, port }, subdomain, code) => {
    const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')
    const host = local ? `${subdomain}.localhost${port ? `:${port}` : ''}` : `${subdomain}.epxcentral.com`
    return `${protocol}//${host}/login?adminHandoff=${encodeURIComponent(code)}&next=dashboard`
}

const wordsOf = (row) => {
    if (row.state === 'ready') return row.problems?.length ? ['warning', `Ready, ${row.problems.length} left out`] : ['success', 'Ready']
    if (row.state === 'filling') return ['info', row.total ? `Filling, ${row.done} of ${row.total}` : 'Filling']
    if (row.state === 'waiting') return ['', 'Waiting its turn']
    if (row.state === 'stopped') return ['danger', 'Stopped part way']
    return ['', 'Not filled yet']
}

const Industry = ({ row, here, canFill, sending, onOpen, onFill, onAgain }) => {
    const [tone, words] = wordsOf(row)
    const current = here === row.key
    return (
        <li className={`demo-row${current ? ' is-here' : ''}`}>
            <div className='demo-row-head'>
                <h4>{row.name}</h4>
                {current ? <Tag tone='success'>You are here</Tag> : <Tag tone={tone}>{words}</Tag>}
            </div>
            <p className='demo-row-company'><strong>{row.company}.</strong> {row.about}</p>
            <ul className='demo-row-shows'>{row.shows.map((line) => <li key={line}>{line}</li>)}</ul>
            {row.state === 'filling' && row.step ? <p className='ux-note' role='status'>{row.step}</p> : null}
            {row.state === 'ready' && row.problems?.length ? (
                <details className='demo-row-problems'><summary>What was left out</summary><ul>{row.problems.map((p) => <li key={p.step}><strong>{p.step}:</strong> {p.why}</li>)}</ul></details>
            ) : null}
            {row.state === 'ready' && row.filledAt ? <p className='ux-note'>Records run up to {new Date(row.filledAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Start over brings them up to today.</p> : null}
            <div className='demo-row-acts'>
                {row.state === 'ready' && !current ? <Button small variant='primary' disabled={!!sending} onClick={() => onOpen(row.key)} aria-label={`Open ${row.name}`}>{sending === row.key ? 'Opening...' : 'Open'}</Button> : null}
                {['empty', 'stopped'].includes(row.state) && canFill ? <Button small disabled={!!sending} onClick={() => onFill([row.key], row.state === 'stopped')} aria-label={`Fill ${row.name} with sample records`}>Fill with sample records</Button> : null}
                {row.state === 'ready' && canFill && !current ? <Button small variant='quiet' disabled={!!sending} onClick={() => onAgain(row)} aria-label={`Start ${row.name} over`}>Start over</Button> : null}
            </div>
        </li>
    )
}

/**
 * The line above every page of the demo workspace and its samples. It opens
 * the list of industries and moves between them. The server decides who may
 * (wageserver UserModule/Demo/demo.js): a workspace that is not one of these
 * never shows it, and its requests would be refused.
 */
const DemoSwitcher = ({ go = (url) => window.location.assign(url) }) => {
    const { fetchServer, server, centralCompany } = useContext(ContextProvider)
    const inDemo = centralCompany?.subdomain === 'demo' || !!centralCompany?.sampleOf
    const [data, setData] = useState(null)
    const [refused, setRefused] = useState(false)
    const [failed, setFailed] = useState('')
    const [open, setOpen] = useState(false)
    const [find, setFind] = useState('')
    const [sending, setSending] = useState('')
    const [mess, setMess] = useState('')
    const [again, setAgain] = useState(null)

    const load = useCallback(async () => {
        const resp = await fetchServer('POST', {}, 'demo/status', server)
        if (resp?.ok && Array.isArray(resp.industries)) { setData(resp); setFailed(''); setRefused(false); return }
        // Someone without the right to switch sees no sign of it. A lost
        // connection keeps the list that was there.
        if (/nothing here|only an admin/i.test(resp?.mess || '')) setRefused(true)
        else setFailed(resp?.mess || 'The industries could not be loaded. Check the connection and try again.')
    }, [fetchServer, server])

    useEffect(() => { if (inDemo) load() }, [inDemo, load])
    const busy = !!data?.industries.some((row) => BUSY.includes(row.state))
    useEffect(() => {
        if (!open || !busy) return undefined
        const timer = setInterval(load, CHECK_MS)
        return () => clearInterval(timer)
    }, [open, busy, load])

    const rows = useMemo(() => {
        const words = find.trim().toLowerCase()
        return (data?.industries || []).filter((row) => !words || [row.name, row.company, row.about, ...row.shows].join(' ').toLowerCase().includes(words))
    }, [data, find])

    if (!inDemo || refused || (!data && !failed)) return null

    const move = async (to) => {
        setSending(to); setMess('')
        const resp = await fetchServer('POST', { to }, 'demo/switch', server)
        if (resp?.handoffCode && resp?.subdomain) { go(addressOf(window.location, resp.subdomain, resp.handoffCode)); return }
        setSending(''); setMess(resp?.mess || 'That workspace could not be opened. Try again.')
    }
    const fill = async (keys, startOver = false) => {
        setSending('fill'); setMess('')
        const resp = await fetchServer('POST', { keys, startOver }, 'demo/load', server)
        setSending(''); setAgain(null)
        if (resp?.ok) setData((was) => ({ ...was, industries: resp.industries }))
        else setMess(resp?.mess || 'Filling could not start. Try again.')
    }

    const here = data?.industries.find((row) => row.key === data.here)
    const unfilled = (data?.industries || []).filter((row) => ['empty', 'stopped'].includes(row.state)).map((row) => row.key)
    return (
        <div className='ux demo-bar'>
            <IoSwapHorizontal className='demo-bar-icon' aria-hidden='true' />
            <div className='demo-bar-text'>
                <strong>{here ? here.name : 'Demo workspace'}</strong>
                <span>{here ? `${here.company}, a made-up company` : 'See how the workspace looks in any industry'}</span>
            </div>
            <div className='demo-bar-acts'>
                {here ? <Button small disabled={!!sending} onClick={() => move('home')}>{sending === 'home' ? 'Opening...' : 'Back to demo workspace'}</Button> : null}
                <Button small variant='primary' onClick={() => { setOpen(true); load() }}>Choose industry</Button>
            </div>
            {open ? (
                <Dialog title='Choose an industry' wide className='demo-dialog' onClose={() => setOpen(false)}
                    footer={data?.canFill && unfilled.length ? <Button disabled={!!sending} onClick={() => fill(unfilled, true)}>Fill all {unfilled.length} not filled yet</Button> : null}
                >
                    <p className='ux-note'>Each industry is a workspace of its own, set up the way a company in it would have it: its own menu, dashboard and settings. The records are made up and no email leaves these workspaces.</p>
                    {mess ? <Notice tone='danger'>{mess}</Notice> : null}
                    {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
                    {data && !data.canFill && data.needs ? <Notice tone='warning' title='Filling is not set up yet'>{data.needs}</Notice> : null}
                    {busy ? <Notice title='Filling in the background'>One industry is filled at a time and each takes a few minutes. You can close this and keep working.</Notice> : null}
                    {!data && !failed ? <Loading label='Loading the industries' /> : null}
                    {data ? <SearchBox label='Find an industry or feature' value={find} onChange={(e) => setFind(e.target.value)} /> : null}
                    {GROUPS.map(([key, title]) => {
                        const list = rows.filter((row) => row.group === key)
                        return list.length ? (
                            <section key={key} className='demo-group' aria-label={title}>
                                <h3 className='ux-section'>{title}</h3>
                                <ul className='demo-list'>{list.map((row) => <Industry key={row.key} row={row} here={data.here} canFill={data.canFill} sending={sending} onOpen={move} onFill={fill} onAgain={setAgain} />)}</ul>
                            </section>
                        ) : null
                    })}
                    {data && !rows.length ? <p className='ux-note'>No industry matches that. Try another word.</p> : null}
                </Dialog>
            ) : null}
            {again ? (
                <Dialog title={`Start ${again.name} over?`} onClose={() => setAgain(null)} onSubmit={() => fill([again.key], true)}
                    footer={<><Button onClick={() => setAgain(null)}>Keep it</Button><Button variant='primary' type='submit' disabled={!!sending}>{sending ? 'Starting...' : 'Clear it and fill it again'}</Button></>}
                >
                    <p>Everything in {again.company} is cleared, including anything added while exploring, and the sample records are entered again with dates up to today.</p>
                </Dialog>
            ) : null}
        </div>
    )
}

export default DemoSwitcher
