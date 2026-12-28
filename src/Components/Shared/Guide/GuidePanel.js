// The guide's side panel. It sits beside the page without covering it, so
// someone can read the steps and do them at the same time.
//
// Hub: the tour for the current module, the setup helper and the setup
// checklist. Chat: the free setup helper (server: setupGuide.js). The
// helper runs on free AI services that may use what they are sent for
// training, which is why it never sees workspace records and why the panel
// says so above the box people type in.
import { useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IoArrowBack, IoCheckmarkCircle, IoClose, IoEllipseOutline, IoSend } from 'react-icons/io5'
import ContextProvider from '../../../Resources/ContextProvider'
import renderMarkdownLite from '../../Epsilon/markdownLite'
import { useGuide } from './GuideContext'
import { AREA_NAMES } from './tours'
import { sendPrefill } from './prefill'

const MAX = 1500
// The conversation lasts for the browser tab's session, so closing the panel
// or moving to another module does not lose it. Drafts are kept with it.
const CHAT_KEY = 'ec.guideChat'
const savedChat = () => {
    try { return JSON.parse(sessionStorage.getItem(CHAT_KEY) || '[]').slice(-30) } catch (e) { return [] }
}

const isAdmin = (record) => record?.status === 'admin' || record?.access === 'admin' || (record?.permissions || []).includes('all')

// What each draft kind is called, where its form lives, and how one item
// reads in the list.
const DRAFTS = {
    warehouses: { title: 'Warehouses', path: '/settings', line: (i) => [i.sales && 'sales made here', i.purchases && 'goods received here'].filter(Boolean).join(', ') || 'stock only' },
    paymentMethods: { title: 'Payment methods', path: '/settings', line: (i) => [i.code, i.type].filter(Boolean).join(', ') },
    uom: { title: 'Units of measure', path: '/settings', line: (i) => [i.code, i.base && i.multiple ? `${i.multiple} x ${i.base}` : 'base unit'].filter(Boolean).join(', ') },
    product_categories: { title: 'Categories', path: '/settings', line: (i) => [i.code, i.type].filter(Boolean).join(', ') },
    accounts: { title: 'Chart of accounts lines', path: '/journals', line: (i) => [i.section, i.why].filter(Boolean).join(': ') },
}

const STOCK = ['inventory', 'pos', 'sales', 'purchase', 'delivery']
const PEOPLE = ['employees', 'hrm-employees']

// The checklist. `needs` is the workspace modules that make a line apply.
const CHECKLIST = [
    { key: 'paymentMethods', label: 'Payment methods', done: (p) => p.paymentMethods > 0, path: '/settings?view=general&list=paymentMethods', admin: true, ask: 'Help me set up my payment methods.' },
    { key: 'warehouses', label: 'Warehouses and locations', done: (p) => p.warehouses > 0, path: '/settings?view=general&list=warehouses', admin: true, ask: 'Help me set up my warehouses and locations.' },
    { key: 'uom', label: 'Units of measure', done: (p) => p.unitsOfMeasure > 0, path: '/settings?view=general&list=uom', admin: true, needs: STOCK, ask: 'Help me set up units of measure for what I sell.' },
    { key: 'categories', label: 'Categories', done: (p) => p.productCategories > 0, path: '/settings?view=general&list=product_categories', admin: true, ask: 'Help me set up my product and expense categories.' },
    { key: 'coa', label: 'Chart of accounts', done: (p) => p.postingAccounts > 0, path: '/journals', ask: 'Help me set up the chart of accounts for my business.' },
    { key: 'links', label: 'Account links', done: (p) => p.accountLinksSaved && p.accountLinksFilled > 0, path: '/settings?view=accounting', admin: true, ask: 'Explain the account links and how to fill them in.' },
    { key: 'departments', label: 'Departments', done: (p) => p.departments > 0, path: '/departments', needs: PEOPLE, ask: 'Help me set up departments.' },
    { key: 'positions', label: 'Positions', done: (p) => p.positions > 0, path: '/positions', needs: PEOPLE, ask: 'Help me set up positions.' },
    { key: 'employees', label: 'Employees', done: (p) => p.employees > 0, path: '/employees', needs: PEOPLE, ask: 'How do I add my employees?' },
    { key: 'products', label: 'Products', done: (p) => p.products > 0, path: '/inventory', needs: STOCK, ask: 'How do I add my products, one by one or from a spreadsheet?' },
]

const FAILURES = {
    NOT_CONFIGURED: 'The setup helper is not switched on for this server yet. The tours and the checklist still work.',
    BUSY: 'The free AI services are busy right now. Please try again in a minute or two.',
}

const Hub = ({ onChat, onClose }) => {
    const { server, fetchServer, companyRecord, enabledModules } = useContext(ContextProvider)
    const guide = useGuide()
    const navigate = useNavigate()
    const [state, setState] = useState({ status: 'loading' })
    const admin = isAdmin(companyRecord)

    const load = () => {
        setState({ status: 'loading' })
        fetchServer('POST', {}, 'setup/progress', server)
            .then((resp) => setState(resp?.ok && resp.progress ? { status: 'ready', progress: resp.progress } : { status: 'failed', mess: resp?.mess }))
            .catch(() => setState({ status: 'failed' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(load, [])

    const seen = guide.progress ? guide.progress[guide.area] : null
    const tourNote = seen?.status === 'done' ? 'You finished this tour.' : seen?.status === 'skipped' ? 'You skipped this tour.' : 'You have not taken this tour yet.'
    const lines = CHECKLIST.filter((line) => !line.needs || line.needs.some((m) => (enabledModules || []).includes(m)))
    const doneCount = state.status === 'ready' ? lines.filter((line) => line.done(state.progress)).length : 0

    return (
        <div className='guide-body'>
            <section className='guide-block'>
                <h3>{AREA_NAMES[guide.area] || 'This screen'}</h3>
                {guide.hasTour ? (
                    <>
                        <p className='guide-muted'>A short walk through this screen, one part at a time. {tourNote}</p>
                        <div className='guide-row'>
                            {guide.paused?.area === guide.area && <button type='button' className='ux-btn is-small' onClick={guide.resumeTour}>Continue from step {guide.paused.index + 1}</button>}
                            <button type='button' className='ux-btn is-primary is-small' onClick={() => guide.startTour()}>Show me around</button>
                        </div>
                    </>
                ) : <p className='guide-muted'>There is no tour for this screen yet. The setup helper can explain it.</p>}
            </section>

            <section className='guide-block'>
                <h3>Setup helper</h3>
                <p className='guide-muted'>Ask how to set something up or how a screen works. It can draft warehouses, payment methods, units, categories and accounts for you to check and save.</p>
                <button type='button' className='ux-btn is-small' onClick={() => onChat()}>Ask the setup helper</button>
            </section>

            <section className='guide-block'>
                <div className='guide-row is-split'>
                    <h3>Getting set up</h3>
                    {state.status === 'ready' && <span className='guide-muted'>{doneCount} of {lines.length} done</span>}
                </div>
                {state.status === 'loading' && <p className='guide-muted' role='status'>Checking how far setup has got...</p>}
                {state.status === 'failed' && (
                    <div className='guide-note is-bad' role='alert'>
                        {state.mess || 'Could not check the setup progress.'} <button type='button' className='guide-link' onClick={load}>Try again</button>
                    </div>
                )}
                {state.status === 'ready' && (
                    <ul className='guide-checklist'>
                        {lines.map((line) => {
                            const done = line.done(state.progress)
                            const blocked = line.admin && !admin
                            return (
                                <li key={line.key} className={done ? 'is-done' : ''}>
                                    {done ? <IoCheckmarkCircle className='guide-tick' aria-label='Done' /> : <IoEllipseOutline className='guide-tick' aria-label='Not done' />}
                                    <span className='guide-check-label'>{line.label}</span>
                                    <span className='guide-check-actions'>
                                        <button type='button' className='guide-link' onClick={() => onChat(line.ask)}>Help</button>
                                        {blocked
                                            ? <span className='guide-muted' title='Only an admin can change Settings'>Admin only</span>
                                            : <button type='button' className='guide-link' onClick={() => { navigate(line.path); onClose() }}>Open</button>}
                                    </span>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </section>
        </div>
    )
}

const DraftCard = ({ draft, admin, onOpen }) => {
    const kind = DRAFTS[draft.kind]
    if (!kind) return null
    const needsAdmin = draft.kind !== 'accounts'
    return (
        <div className='guide-draft'>
            <div className='guide-draft-head'>
                <strong>{kind.title} to check</strong>
                <span className='guide-muted'>Nothing is saved until you press Save in the form.</span>
            </div>
            <ul>
                {draft.items.map((item) => (
                    <li key={`${item.name}-${item.code || item.section || ''}`}>
                        <span>
                            <b>{item.name}</b>
                            <small>{kind.line(item)}</small>
                        </span>
                        {needsAdmin && !admin
                            ? <span className='guide-muted'>An admin saves these</span>
                            : <button type='button' className='ux-btn is-small' onClick={() => onOpen(draft.kind, item)}>Open in form</button>}
                    </li>
                ))}
            </ul>
        </div>
    )
}

const Chat = ({ seed, onSeedUsed }) => {
    const { server, fetchServer, companyRecord } = useContext(ContextProvider)
    const guide = useGuide()
    const navigate = useNavigate()
    const [messages, setMessages] = useState(savedChat)
    const [text, setText] = useState('')
    const [sending, setSending] = useState(false)
    const [failed, setFailed] = useState(null) // { mess, retry }
    const list = useRef(null)
    const box = useRef(null)
    const admin = isAdmin(companyRecord)

    useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [messages, sending, failed])
    useEffect(() => {
        try { sessionStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-30))) } catch (e) { /* storage full or blocked: the chat still works */ }
    }, [messages])

    const send = async (raw, step) => {
        const message = String(raw || '').trim().slice(0, MAX)
        if (!message || sending) return
        const history = messages.map((m) => ({ role: m.role, text: m.text })).slice(-8)
        setMessages((now) => [...now, { role: 'user', text: message }])
        setText('')
        setFailed(null)
        setSending(true)
        const resp = await fetchServer('POST', { area: guide.area, message, step, history }, 'ai/guide/message', server).catch(() => null)
        setSending(false)
        if (resp?.ok && resp.text) {
            setMessages((now) => [...now, { role: 'assistant', text: resp.text, drafts: resp.drafts || [] }])
            return
        }
        // The question stays in the box, so trying again needs no retyping.
        setMessages((now) => now.slice(0, -1))
        setText(message)
        setFailed({ mess: FAILURES[resp?.code] || resp?.mess || 'The helper did not answer. Check the connection and try again.' })
    }

    useEffect(() => {
        if (seed?.text) {
            send(seed.text, seed.step)
            onSeedUsed()
        } else {
            box.current?.focus()
        }
        // Only a new seed should send.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seed])

    const openInForm = (kind, item) => {
        navigate(DRAFTS[kind].path)
        // After the navigation, so the screen it opens can pick it up.
        setTimeout(() => sendPrefill(kind, item), 0)
    }

    return (
        <div className='guide-chat'>
            <p className='guide-privacy'>
                This helper uses free AI services. It sees the help pages and how far your setup has got, never your records. Do not type bank details or anyone&rsquo;s personal details here.
            </p>
            <div className='guide-messages' ref={list} aria-live='polite'>
                {!messages.length && !sending && (
                    <div className='guide-empty'>
                        <p>Try one of these, or ask your own question:</p>
                        {['What should I set up first?', 'I run a restaurant with a kitchen and two bars. Which warehouses do I need?', 'Explain the account links.'].map((q) => (
                            <button key={q} type='button' className='guide-suggest' onClick={() => send(q)}>{q}</button>
                        ))}
                    </div>
                )}
                {messages.map((m, at) => (
                    <div key={at} className={`guide-msg is-${m.role}`}>
                        {m.role === 'assistant' ? <div className='epsilon-md'>{renderMarkdownLite(m.text)}</div> : <p>{m.text}</p>}
                        {(m.drafts || []).map((draft) => <DraftCard key={draft.kind} draft={draft} admin={admin} onOpen={openInForm} />)}
                    </div>
                ))}
                {sending && <div className='guide-msg is-assistant is-waiting' role='status'>Working on an answer...</div>}
                {failed && <div className='guide-note is-bad' role='alert'>{failed.mess}</div>}
            </div>
            <form className='guide-input' onSubmit={(event) => { event.preventDefault(); send(text) }}>
                <textarea
                    ref={box}
                    value={text}
                    maxLength={MAX}
                    rows={2}
                    placeholder='Ask about setup or this screen'
                    aria-label='Question for the setup helper'
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(text) } }}
                />
                <button type='submit' className='ux-btn is-primary is-icon' aria-label='Send' disabled={sending || !text.trim()}><IoSend /></button>
            </form>
            {text.length > MAX - 200 && <p className='guide-count'>{text.length} / {MAX}</p>}
        </div>
    )
}

const GuidePanel = ({ view, onView, onClose, seed, onSeedUsed }) => {
    const guide = useGuide()
    const panel = useRef(null)
    useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape' && panel.current?.contains(document.activeElement)) onClose() }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [onClose])

    return (
        <aside className='ux guide-panel' ref={panel} aria-label='Guide'>
            <header className='guide-head'>
                {view === 'chat' && <button type='button' className='ux-btn is-quiet is-icon' aria-label='Back to the guide' onClick={() => onView('hub')}><IoArrowBack /></button>}
                <h2>{view === 'chat' ? 'Setup helper' : 'Guide'}</h2>
                <button type='button' className='ux-btn is-quiet is-icon' aria-label='Close the guide' onClick={onClose}><IoClose /></button>
            </header>
            {/* Both stay mounted, so going back to the hub keeps the conversation. */}
            <div className='guide-view' hidden={view !== 'chat'}><Chat seed={seed} onSeedUsed={onSeedUsed} /></div>
            <div className='guide-view' hidden={view === 'chat'}><Hub onChat={(ask) => guide.openHelper(ask)} onClose={onClose} /></div>
        </aside>
    )
}

export default GuidePanel
