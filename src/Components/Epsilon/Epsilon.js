// Epsilon, the AI assistant launcher + chat panel, mounted once at the
// App.js root (alongside Notify/the update-progress banner) so it's present
// across every module without per-page wiring. Talks to
// wageserver/UserModule/AIAssistant/epsilon.js's streaming
// POST /ai/epsilon/message/stream (via streamEpsilon.js), the blocking
// POST /ai/epsilon/message (kept only for the confirm-action follow-ups),
// GET /ai/epsilon/conversations, GET /ai/epsilon/history, and
// POST /ai/epsilon/clear, the same authenticated fetchServer every other
// component already uses, so it's automatically tenant/permission-scoped to
// whoever is logged in.
import './Epsilon.css'
import { useState, useEffect, useLayoutEffect, useRef, useContext, useMemo } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import renderMarkdownLite from './markdownLite'
import streamEpsilonMessage from './streamEpsilon'
import { generatePDF, generateExcel } from '../../utils/exportUtils'
import { getSpeechSupport, speak, stopSpeaking } from '../../Resources/speechVoice'
import { twoDp } from '../../Resources/twoDp'
import {
    MdAdd, MdBuild, MdCheck, MdChevronLeft, MdChevronRight, MdClose, MdCloseFullscreen, MdContentCopy, MdDarkMode,
    MdDeleteOutline, MdEdit, MdErrorOutline, MdExpandMore, MdGridOn, MdHistory, MdLightMode, MdMic, MdMoreHoriz,
    MdOpenInFull, MdPictureAsPdf, MdRefresh, MdSchedule, MdSend, MdStop, MdVolumeOff, MdVolumeUp, MdWarningAmber,
} from 'react-icons/md'
import { Button, Empty, LoadFailed, Loading, Paged } from '../Shared/ui/kit'
import '../Shared/ui/kit.css'
import { EPSILON_MOUNTED } from './askEpsilon'

const STYLE_OPTIONS = [
    { value: 'quick', label: 'Quick', note: 'Short answers' },
    { value: 'balanced', label: 'Balanced', note: 'The usual' },
    { value: 'detailed', label: 'Detailed', note: 'Full explanations' },
]
// Starting points for an empty chat. Pressing one puts it in the box to
// edit or send, so nothing is asked on the person's behalf.
const STARTERS = [
    'What can you do for me?',
    'Why is this transaction blocked?',
    'Explain the figures on my dashboard',
]
// The past chats list in the full-screen view shows this many at a time.
const CHATS_PER_PAGE = 12
const STYLE_STORAGE_KEY = 'epsilon-response-style'
const THEME_STORAGE_KEY = 'epsilon-theme'
const AUTO_SPEAK_STORAGE_KEY = 'epsilon-auto-speak'

// Purchase order card: each line's quantity, purchase UOM and unit cost as
// the user has set them. Every UOM offered is built on the line's own base
// unit (purchaseAdvisor.js uomOptionsFor), so quantity x multiple is always
// the stock that arrives, and a unit cost is per the chosen UOM. Cards saved
// before these fields existed fall back to the line's one UOM.
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const poUomOptions = (line) => (Array.isArray(line.uomOptions) && line.uomOptions.length
    ? line.uomOptions
    : [{ code: line.purchaseUom, name: line.purchaseUom, multiple: line.quantity ? (Number(line.baseQuantity) / Number(line.quantity)) || 1 : 1 }])
const poMultiple = (line, code) => poUomOptions(line).find((o) => o.code === code)?.multiple || 1
const poWeeks = (p) => Math.max(1, Math.round(Number(p.coverWeeks ?? p.preview?.coverWeeks ?? 2)) || 2)
const poLineState = (p, line) => {
    const edit = p.lineEdits?.[line.productId] || {}
    const uom = edit.uom ?? line.purchaseUom
    const qty = edit.qty ?? line.quantity
    const cost = edit.cost ?? line.unitCost
    const multiple = poMultiple(line, uom)
    const qtyNum = Number(qty)
    const costNum = Number(cost)
    const valid = qty !== '' && Number.isFinite(qtyNum) && qtyNum > 0 && cost !== '' && Number.isFinite(costNum) && costNum >= 0
    return { uom, qty, cost, multiple, manual: !!edit.manual, valid, baseQty: round2((qtyNum || 0) * multiple), total: round2((qtyNum || 0) * (costNum || 0)) }
}
// Quantity for the chosen weeks: the line's sales over that time plus what
// it is already short of its restock level, in base units, then whole UOMs.
const poCoverQty = (line, weeks, multiple) => {
    const base = Math.max(1, Math.ceil((Number(line.avgDailySales) || 0) * 7 * weeks + Math.max(0, Number(line.shortfallBase) || 0)))
    return Math.max(1, Math.ceil(base / (multiple || 1)))
}
const hasPlanning = (line) => line.avgDailySales !== undefined

// Friendly status text per backend tool name (see epsilon.js's TOOLS list).
// Falls back to a title-cased version of the raw name for any tool not
// listed here, so a newly-added tool never shows up blank.
const TOOL_STATUS_LABELS = {
    diagnose_blockage: 'Checking why that’s blocked…',
    trace_record_history: 'Tracing the transaction history…',
    who_can_approve: 'Checking who can approve this…',
    check_document_approval_status: 'Checking approval status…',
    list_approval_requests: 'Checking the approvals queue…',
    check_session_close_readiness: 'Checking session close readiness…',
    search_directory: 'Looking that up…',
    explain_topic: 'Looking that up…',
    interpret_accounting_view: 'Reading the accounting figures…',
    generate_report: 'Generating the report…',
    recommend_reorders: 'Checking stock levels…',
    propose_purchase_order: 'Drafting a purchase order…',
    propose_script_correction: 'Preparing a data correction…',
    analyze_profit_opportunities: 'Analyzing revenue and expenses…',
    explain_purchase_reversal_block: 'Checking the purchase reversal…',
    explain_reconciliation_status: 'Checking reconciliation status…',
    explain_accommodation_balance: 'Checking the accommodation balance…',
    explain_rental_balance: 'Checking the rental balance…',
    explain_sales_debt: 'Checking outstanding sales debt…',
    explain_outstanding_shortage: 'Checking the outstanding shortage…',
    explain_account_validity: 'Checking the account…',
    explain_chart_of_accounts_block: 'Checking the chart of accounts…',
    explain_gl_mapping: 'Checking the GL mapping…',
    explain_order_discrepancy: 'Checking the order discrepancy…',
    explain_module_entitlement: 'Checking your plan entitlement…',
    explain_payslip: 'Reading the payslip…',
    explain_attendance_block: 'Checking attendance…',
    explain_employee_receivable: 'Checking the employee receivable…',
    hrm_attendance_month: 'Reading HRM attendance…',
    hrm_payroll: 'Reading HRM payroll…',
    explain_partner_aging: 'Checking partner aging…',
    check_partner_ledger_drift: 'Checking the partner ledger…',
    explain_asset_value: 'Checking asset value…',
    explain_depreciation_due: 'Checking depreciation…',
    bc_overview: 'Checking your Business Central access…',
    bc_dashboard: 'Reading the BC dashboard…',
    bc_explain_figure: 'Looking up what that figure means…',
    bc_find_reports: 'Finding the right BC report…',
    bc_run_report: 'Running the BC report…',
    bc_drill: 'Reading the entries behind that figure…',
    bc_financial_analysis: 'Working out the financial ratios…',
    bc_trend: 'Reading the months of the year…',
    bc_what_if: 'Working out the estimate…',
    bc_reconciliations: 'Reading the reconciliations…',
    bc_accountability: 'Reading the accountability record…',
    bc_sync: 'Checking the BC sync…',
    bc_einvoice: 'Checking e-invoicing…',
}
const toolStatusLabel = (toolName) => (
    TOOL_STATUS_LABELS[toolName]
    || `Checking ${String(toolName || '').replace(/_/g, ' ')}…`
)

// Which model answered is never shown here, only that Epsilon answered
// (owner decision, 28 Dec 2026). The server no longer sends the model name;
// central admin sees it in the answer log.

const formatTokens = (n) => {
    const num = Number(n || 0)
    if (num >= 1000) return `${(num / 1000).toFixed(num >= 10000 ? 0 : 1)}k`
    return String(num)
}

// "resets at 4:32 PM (in 45m)", short enough for an inline footer.
const formatResetIn = (resetAt) => {
    if (!resetAt) return ''
    const diffMs = Number(resetAt) - Date.now()
    if (diffMs <= 0) return 'now'
    const mins = Math.round(diffMs / 60000)
    if (mins < 1) return 'in under a minute'
    if (mins < 60) return `in ${mins}m`
    const hours = Math.floor(mins / 60)
    const remMins = mins % 60
    return remMins ? `in ${hours}h ${remMins}m` : `in ${hours}h`
}

const formatTime = (date) => {
    try {
        return new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    } catch (e) {
        return ''
    }
}

const formatRelativeTime = (timestamp) => {
    if (!timestamp) return ''
    const diffMs = Date.now() - Number(timestamp)
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
    try { return new Date(timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) } catch (e) { return '' }
}

const resolveDefaultTheme = () => {
    try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY)
        if (stored === 'light' || stored === 'dark') return stored
    } catch (e) { /* ignore */ }
    try {
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark'
    } catch (e) { /* ignore */ }
    return 'light'
}

const Epsilon = () => {
    const { server, fetchServer, company, companyRecord, centralCompany } = useContext(ContextProvider)
    // Same shape every real export caller already builds (e.g.
    // BusinessPartners.js), exportUtils.js's generatePDF reads
    // companyInfo.name directly with no fallback, so this must never be
    // undefined by the time an export button is clickable.
    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])
    const [open, setOpen] = useState(false)
    const [expanded, setExpanded] = useState(false)
    const [menuOpen, setMenuOpen] = useState(false)
    const [messages, setMessages] = useState([]) // { role: 'user'|'assistant', text, at, streaming?, proposal? }
    const [draft, setDraft] = useState('')
    const [sending, setSending] = useState(false)
    const [toolStatus, setToolStatus] = useState(null)
    // Live "tokens so far" while a reply is written. Reset at the start of
    // every turn; the settled figures then live on the message (m.usage).
    const [liveTokens, setLiveTokens] = useState(0)
    const [historyLoaded, setHistoryLoaded] = useState(false)
    // Kept apart from "no messages yet": a chat that failed to load must say
    // so and offer to try again, never look like an empty chat.
    const [historyFailed, setHistoryFailed] = useState(false)
    const [error, setError] = useState('')
    // The message whose reply failed, so the error can offer to send it again.
    const [retryText, setRetryText] = useState('')
    const [copiedIndex, setCopiedIndex] = useState(null)
    const [expandedThinkingIndex, setExpandedThinkingIndex] = useState(null)
    const [style, setStyle] = useState(() => {
        try { return localStorage.getItem(STYLE_STORAGE_KEY) || 'balanced' } catch (e) { return 'balanced' }
    })
    const [theme, setTheme] = useState(resolveDefaultTheme)
    const [conversations, setConversations] = useState([])
    const [conversationsLoaded, setConversationsLoaded] = useState(false)
    const [conversationsFailed, setConversationsFailed] = useState(false)
    const [chatsPage, setChatsPage] = useState(1)
    const [activeConversationId, setActiveConversationId] = useState(null)
    // A thought typed while Epsilon is still streaming a reply, can't be
    // injected into that in-flight request (the API has no such thing), so
    // it's queued and auto-sent as soon as the current reply finishes,
    // rather than making the user watch the reply finish, remember what
    // they wanted to add, and retype it into a brand new message.
    const [queuedFollowUp, setQueuedFollowUp] = useState('')
    // Voice input/output, both entirely browser-native (SpeechRecognition /
    // speechSynthesis); no audio ever reaches our backend, only the
    // resulting text (same as a typed message). See speechVoice.js.
    const { sttSupported, ttsSupported } = useMemo(() => getSpeechSupport(), [])
    const [isListening, setIsListening] = useState(false)
    const [isSpeaking, setIsSpeaking] = useState(false)
    const [voicePreference, setVoicePreference] = useState({ gender: 'female', accent: 'en-US' })
    const [autoSpeakEnabled, setAutoSpeakEnabled] = useState(() => {
        try { return localStorage.getItem(AUTO_SPEAK_STORAGE_KEY) === 'true' } catch (e) { return false }
    })
    // Full-screen "voice mode" (the orb), a continuous listen-respond-speak
    // loop, distinct from the small mic-into-textbox affordance: tapping the
    // mic opens this instead of just dictating one message.
    const [voiceModeOpen, setVoiceModeOpen] = useState(false)
    const [voicePhase, setVoicePhase] = useState('idle') // idle | listening | processing | speaking
    const voiceModeOpenRef = useRef(false)
    useEffect(() => { voiceModeOpenRef.current = voiceModeOpen }, [voiceModeOpen])
    // Mirrors voicePhase for the same reason sendingRef mirrors sending.
    // The "still working" timer below fires from a setTimeout callback,
    // which closes over whatever render was active when it was armed and
    // would otherwise see a stale phase.
    const voicePhaseRef = useRef('idle')
    useEffect(() => { voicePhaseRef.current = voicePhase }, [voicePhase])
    const stillWorkingTimerRef = useRef(null)
    const bottomRef = useRef(null)
    const inputRef = useRef(null)
    const mountedRef = useRef(true)
    const abortControllerRef = useRef(null)
    const recognitionRef = useRef(null)
    const recognitionCancelledRef = useRef(false)
    // Drives the orb's live reactive pulse (a CSS custom property, --level,
    // read straight off the DOM node via rAF, deliberately NOT React state,
    // since this updates far too often, ~60fps, for setState to be sane).
    // Listening used to also drive this from real mic amplitude via a
    // second, independent getUserMedia stream, removed (not just disabled)
    // after a real, repeated "voice input just doesn't hear me at all"
    // report: a second concurrent capture of the same input device
    // alongside SpeechRecognition's own internal one is a known class of
    // interference on some browser/OS/driver combinations, and working
    // speech recognition matters far more than the orb's decorative
    // amplitude reactivity while listening (it still pulses via a CSS-only
    // keyframe instead, see .epsilon-orb-listening). Speaking's own pulse
    // (below) is unaffected, it's driven by TTS word-boundary events, no
    // microphone access involved at all.
    const orbCoreRef = useRef(null)
    const speakLevelRef = useRef(0)
    const speakRafRef = useRef(null)
    const speakBoundaryFiredRef = useRef(false)
    const speakFallbackTimerRef = useRef(null)
    const speakFallbackIntervalRef = useRef(null)
    // Mirrors queuedFollowUp for reliable reads from inside sendMessage's
    // async closure, the closure's own `queuedFollowUp` binding is captured
    // at call time and won't see a state update made mid-stream via setState.
    const queuedFollowUpRef = useRef('')
    // Mirrors `sending` for the same reason, but critically also for the
    // SpeechRecognition 'onend' callback: that callback closes over whatever
    // render was active when listening started, so reading the `sending`
    // state directly there can be stale by the time the user actually stops
    // talking. A ref's `.current` is always live regardless of which
    // render's closure reads it.
    const sendingRef = useRef(false)
    useEffect(() => { sendingRef.current = sending }, [sending])

    useEffect(() => () => {
        mountedRef.current = false
        abortControllerRef.current?.abort()
        recognitionRef.current?.abort()
        stopSpeaking()
        stopSpeakLevelLoop()
        clearStillWorkingTimer()
        // stopSpeakLevelLoop is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Tenant-wide voice preference an admin set in Settings > Billing >
    // Epsilon AI, fetched once the panel is actually opened (same trigger
    // as history loading; no point fetching before the user ever opens it).
    const [voicePrefLoaded, setVoicePrefLoaded] = useState(false)
    useEffect(() => {
        // Needed for STT too (recognition.lang), not just TTS, fetch
        // whenever either voice capability exists, not only when speaking
        // replies back is possible.
        if (!open || voicePrefLoaded || (!ttsSupported && !sttSupported)) return
        (async () => {
            const resp = await fetchServer('GET', {}, 'ai/epsilon/voice-preference', server)
            if (!mountedRef.current) return
            if (!resp.err && resp.ok) {
                setVoicePreference({ gender: resp.voiceGender || 'female', accent: resp.voiceAccent || 'en-US' })
            }
            setVoicePrefLoaded(true)
        })()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    // Real vendor list, for the editable vendor picker on a purchase-order
    // proposal's table, same generic gateway (getDocsDetails, collection:
    // 'Vendors') Purchase.js itself uses to populate its own vendor
    // dropdown, so this is always the same registered-vendor list a human
    // filling the real form would see. Fetched once the panel opens, not
    // gated on an actual proposal existing yet, cheap, and avoids a visible
    // delay the first time a purchase_order card appears.
    const [vendorsList, setVendorsList] = useState([])
    const [vendorsListLoaded, setVendorsListLoaded] = useState(false)
    useEffect(() => {
        if (!open || vendorsListLoaded || !company) return
        (async () => {
            const resp = await fetchServer('POST', { database: company, collection: 'Vendors' }, 'getDocsDetails', server)
            if (!mountedRef.current) return
            if (!resp.err && Array.isArray(resp.record)) setVendorsList(resp.record)
            setVendorsListLoaded(true)
        })()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, company])

    useEffect(() => {
        if (!open || historyLoaded) return
        (async () => {
            const resp = await fetchServer('GET', {}, 'ai/epsilon/history', server)
            if (!mountedRef.current) return
            if (!resp.err && resp.ok && Array.isArray(resp.messages)) {
                setMessages(resp.messages)
                if (resp.conversationId) setActiveConversationId(resp.conversationId)
                setHistoryFailed(false)
            } else {
                setHistoryFailed(true)
            }
            setHistoryLoaded(true)
        })()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    const loadConversations = async () => {
        const resp = await fetchServer('GET', {}, 'ai/epsilon/conversations', server)
        if (!mountedRef.current) return
        if (!resp.err && resp.ok && Array.isArray(resp.conversations)) {
            setConversations(resp.conversations)
            setConversationsFailed(false)
        } else {
            setConversationsFailed(true)
        }
        setConversationsLoaded(true)
    }

    // Manual refresh, re-fetches whatever conversation is currently open
    // (not necessarily the most recent one) plus the sidebar list, without
    // requiring a full close/reopen of the widget. Resets the loaded flags
    // first so the same loading state the initial open uses shows here too,
    // rather than silently swapping content in.
    const [isRefreshingChat, setIsRefreshingChat] = useState(false)
    const refreshChat = async () => {
        if (isRefreshingChat) return
        setIsRefreshingChat(true)
        setHistoryLoaded(false)
        try {
            const resp = await fetchServer(
                'GET',
                activeConversationId ? { conversationId: activeConversationId } : {},
                'ai/epsilon/history',
                server
            )
            if (!mountedRef.current) return
            if (!resp.err && resp.ok && Array.isArray(resp.messages)) {
                setMessages(resp.messages)
                if (resp.conversationId) setActiveConversationId(resp.conversationId)
                setHistoryFailed(false)
            } else {
                setHistoryFailed(true)
            }
        } finally {
            if (mountedRef.current) setHistoryLoaded(true)
        }
        if (conversationsLoaded) {
            setConversationsLoaded(false)
            await loadConversations()
        }
        if (mountedRef.current) setIsRefreshingChat(false)
    }

    useEffect(() => {
        if (expanded && !conversationsLoaded) loadConversations()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expanded])

    // Collapsed and expanded are two separate, mutually-exclusive DOM
    // subtrees (see the conditional render below), switching `expanded`
    // unmounts one and mounts the other, so bottomRef points at a brand new
    // node that has never been scrolled. Without `expanded` in the deps,
    // this effect never re-ran on that toggle, which is why expanding used
    // to land at the top of the conversation instead of the last message.
    // Jump instantly on open/expand transitions (nothing to animate through
    // yet); keep the smooth scroll for new messages arriving while already open.
    const prevExpandedRef = useRef(expanded)
    useEffect(() => {
        if (!open || !bottomRef.current) return
        const justToggledExpanded = prevExpandedRef.current !== expanded
        prevExpandedRef.current = expanded
        bottomRef.current.scrollIntoView({ behavior: justToggledExpanded ? 'auto' : 'smooth' })
    }, [messages.length, sending, open, expanded])

    useEffect(() => {
        if (open) {
            // Focus shortly after the panel mounts/animates in.
            const t = setTimeout(() => inputRef.current?.focus(), 80)
            return () => clearTimeout(t)
        }
    }, [open, expanded])

    // Tells the guide (GuideContext.js) when the panel opens and closes, so
    // the Epsilon chat tour is offered over whatever screen is underneath.
    useEffect(() => {
        window.dispatchEvent(new CustomEvent('wc:epsilon-panel', { detail: { open } }))
    }, [open])
    useEffect(() => () => window.dispatchEvent(new CustomEvent('wc:epsilon-panel', { detail: { open: false } })), [])

    // Lets any other component open Epsilon pre-seeded with a question.
    // E.g. an "Ask Epsilon why" affordance next to a blocked-action error.
    // Without that component needing to import/control this one directly.
    // Same wc:*-CustomEvent convention App.js already uses for dashboard-
    // summary updates. The Business Central pages use it through
    // askEpsilon.js.
    // Pages show their "Ask Epsilon" buttons only while this is mounted
    // (askEpsilon.js).
    useEffect(() => {
        window.__wcEpsilonMounted = true
        document.body.classList.add('has-epsilon')
        window.dispatchEvent(new CustomEvent(EPSILON_MOUNTED, { detail: { mounted: true } }))
        return () => {
            window.__wcEpsilonMounted = false
            document.body.classList.remove('has-epsilon')
            window.dispatchEvent(new CustomEvent(EPSILON_MOUNTED, { detail: { mounted: false } }))
        }
    }, [])

    useEffect(() => {
        const handler = (e) => {
            setOpen(true)
            if (e.detail?.question) setDraft(e.detail.question)
        }
        window.addEventListener('wc:epsilon-ask', handler)
        return () => window.removeEventListener('wc:epsilon-ask', handler)
    }, [])

    // The box grows with what is in it, up to its max-height in Epsilon.css.
    // A question drafted by an Ask Epsilon button is often two or three lines,
    // and at one line the person could not read what they were about to send.
    useLayoutEffect(() => {
        const box = inputRef.current
        if (!box) return
        box.style.height = 'auto'
        box.style.height = `${box.scrollHeight + 2}px`
    }, [draft, open])

    const changeStyle = (value) => {
        setStyle(value)
        try { localStorage.setItem(STYLE_STORAGE_KEY, value) } catch (e) { /* ignore */ }
        setMenuOpen(false)
    }

    const toggleTheme = () => {
        setTheme((prev) => {
            const next = prev === 'dark' ? 'light' : 'dark'
            try { localStorage.setItem(THEME_STORAGE_KEY, next) } catch (e) { /* ignore */ }
            return next
        })
    }

    // Text-mode convenience, reads every reply aloud without opening full
    // voice mode. A personal preference (like theme/style), not tenant
    // policy, so it lives in localStorage rather than the server.
    const toggleAutoSpeak = () => {
        setAutoSpeakEnabled((prev) => {
            const next = !prev
            try { localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, String(next)) } catch (e) { /* ignore */ }
            if (!next) stopEpsilonSpeaking()
            return next
        })
    }

    const clearQueuedFollowUp = () => {
        queuedFollowUpRef.current = ''
        setQueuedFollowUp('')
    }

    // Purely a client-side reset now, no server call. The next message sent
    // creates a fresh conversation server-side; nothing is deleted here.
    const startNewChat = () => {
        setMenuOpen(false)
        abortControllerRef.current?.abort()
        setSending(false)
        setToolStatus(null)
        setMessages([])
        setActiveConversationId(null)
        setError('')
        setRetryText('')
        setHistoryFailed(false)
        clearQueuedFollowUp()
        setTimeout(() => inputRef.current?.focus(), 50)
    }

    const selectConversation = async (conversationId) => {
        if (conversationId === activeConversationId) return
        abortControllerRef.current?.abort()
        setSending(false)
        setToolStatus(null)
        setMenuOpen(false)
        setError('')
        clearQueuedFollowUp()
        setMessages([])
        setActiveConversationId(conversationId)
        setRetryText('')
        setHistoryFailed(false)
        setHistoryLoaded(false)
        const resp = await fetchServer('GET', { conversationId }, 'ai/epsilon/history', server)
        if (!mountedRef.current) return
        if (!resp.err && resp.ok && Array.isArray(resp.messages)) {
            setMessages(resp.messages)
        } else {
            setHistoryFailed(true)
        }
        setHistoryLoaded(true)
    }

    const deleteConversation = async (conversationId, e) => {
        e?.stopPropagation()
        setConversations((prev) => prev.filter((c) => c.conversationId !== conversationId))
        if (conversationId === activeConversationId) {
            startNewChat()
        }
        await fetchServer('POST', { conversationId }, 'ai/epsilon/clear', server)
    }

    // ===== Orb reactivity: word-boundary pulses (with a timed fallback for
    // voices that never fire them) while speaking, driving the same --level
    // CSS custom property the orb core reads, set directly via the DOM (not
    // React state, this updates at up to 60fps, way too hot a path for
    // setState/re-render). Listening's own reactivity is CSS-only now, see
    // orbCoreRef's comment above for why the mic-amplitude version was
    // removed. =====

    const setOrbLevel = (level) => {
        orbCoreRef.current?.style.setProperty('--level', String(level))
    }

    const stopSpeakLevelLoop = () => {
        if (speakRafRef.current) cancelAnimationFrame(speakRafRef.current)
        speakRafRef.current = null
        if (speakFallbackTimerRef.current) clearTimeout(speakFallbackTimerRef.current)
        speakFallbackTimerRef.current = null
        if (speakFallbackIntervalRef.current) clearInterval(speakFallbackIntervalRef.current)
        speakFallbackIntervalRef.current = null
        speakLevelRef.current = 0
        setOrbLevel(0)
    }

    const startSpeakLevelLoop = () => {
        speakBoundaryFiredRef.current = false
        const decay = () => {
            speakLevelRef.current *= 0.85
            if (speakLevelRef.current < 0.02) speakLevelRef.current = 0
            setOrbLevel(speakLevelRef.current)
            speakRafRef.current = requestAnimationFrame(decay)
        }
        speakRafRef.current = requestAnimationFrame(decay)
        // Some voices never fire 'onboundary' at all, if none has landed
        // shortly after speech starts, fall back to a steady synthetic pulse
        // so the orb still looks alive rather than sitting dead-still.
        speakFallbackTimerRef.current = setTimeout(() => {
            if (speakBoundaryFiredRef.current) return
            speakFallbackIntervalRef.current = setInterval(() => { speakLevelRef.current = 0.75 }, 260)
        }, 450)
    }

    const bumpSpeakLevel = () => {
        speakBoundaryFiredRef.current = true
        if (speakFallbackIntervalRef.current) { clearInterval(speakFallbackIntervalRef.current); speakFallbackIntervalRef.current = null }
        speakLevelRef.current = 1
    }

    const stopEpsilonSpeaking = () => {
        stopSpeaking()
        stopSpeakLevelLoop()
        setIsSpeaking(false)
    }

    // ===== Voice-mode progress narration, confirmed live: while a turn was
    // doing real work (tool calls, a slow generation), voice mode just sat
    // in total silence until the final answer, indistinguishable from being
    // stuck. This speaks the same tool-status labels already shown visually
    // in text mode (toolStatusLabel), plus a periodic "still working" nudge
    // for a single long-running step with no new tool_start to announce. =====

    // Every speak() call (interim status or the final answer) gets the next
    // generation number; a callback only acts if its generation is still
    // current, prevents a slow-to-fire interim onEnd from clobbering state
    // a NEWER speak call (the final answer, or a later status update)
    // already moved past. speak() itself cancels whatever's currently
    // playing before starting the next one, so at most one is ever
    // "current" at a time regardless of how many were requested.
    const speakGenerationRef = useRef(0)

    const clearStillWorkingTimer = () => {
        if (stillWorkingTimerRef.current) clearTimeout(stillWorkingTimerRef.current)
        stillWorkingTimerRef.current = null
    }

    // Speaks a short interim status (a tool label, or the "still working"
    // nudge) without triggering the auto-relisten the FINAL answer's own
    // speak() call does in the 'done' handler below, this is mid-turn, not
    // the end of one.
    const speakInterim = (text) => {
        if (!ttsSupported || !text || !voiceModeOpenRef.current) return
        const myGen = ++speakGenerationRef.current
        speak(text, {
            gender: voicePreference.gender,
            accent: voicePreference.accent,
            onStart: () => {
                if (speakGenerationRef.current !== myGen) return
                setIsSpeaking(true)
                setVoicePhase('speaking')
            },
            onEnd: () => {
                if (speakGenerationRef.current !== myGen) return
                setIsSpeaking(false)
                if (voiceModeOpenRef.current) {
                    setVoicePhase('processing')
                    armStillWorkingTimer()
                }
            },
            onError: () => {
                if (speakGenerationRef.current !== myGen) return
                setIsSpeaking(false)
                if (voiceModeOpenRef.current) setVoicePhase('processing')
            },
        })
    }

    // Re-arms itself (via speakInterim's own onEnd above) for as long as the
    // turn stays in 'processing' with nothing new to announce, a single
    // slow tool call or generation still gets a periodic audible nudge
    // instead of the silence that prompted this feature.
    const armStillWorkingTimer = () => {
        clearStillWorkingTimer()
        stillWorkingTimerRef.current = setTimeout(() => {
            if (voiceModeOpenRef.current && voicePhaseRef.current === 'processing') {
                speakInterim('Still working on it…')
            }
        }, 7000)
    }

    // Stops the current SpeechRecognition session. `cancel: true` (mic
    // clicked again, orb tapped while listening, voice mode closed) discards
    // whatever was heard so far; `cancel: false` (browser detected trailing
    // silence on its own, the built-in "user stopped talking" signal) keeps
    // it and 'onend' below sends it.
    const stopListening = (cancel = false) => {
        if (!recognitionRef.current) return
        recognitionCancelledRef.current = cancel
        if (cancel) recognitionRef.current.abort()
        else recognitionRef.current.stop()
    }

    const startListening = () => {
        if (!sttSupported) return
        if (isListening) { stopListening(true); return }
        // Clear any leftover error from a previous attempt/turn before this
        // one starts, otherwise the onend fallback's setError(prev => prev
        // || …) below could preserve a stale, unrelated message instead of
        // reflecting THIS attempt's own outcome.
        setError('')
        // Never let Epsilon's own voice bleed into the mic.
        stopEpsilonSpeaking()
        const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition
        const recognition = new SpeechRecognitionCtor()
        // Deliberately NOT voicePreference.accent, that's an admin-set
        // preference for how EPSILON's spoken replies sound (TTS), matched
        // loosely/gracefully against whatever voices the browser happens to
        // have (see speechVoice.js's pickVoice). Speech RECOGNITION is a
        // completely different, much stricter API, confirmed live: setting
        // recognition.lang to "en-NG" (a real, valid accent option in this
        // same Settings screen) made recognition silently produce zero
        // results on every attempt, with no visible cause (the resulting
        // empty transcript looked identical to "the user said nothing",
        // see the onerror/onend fix below for the other half of this).
        // en-US is universally supported by every browser implementing this
        // API and handles a wide range of real accents reasonably well.
        recognition.lang = 'en-US'
        recognition.continuous = false
        recognition.interimResults = true
        recognition.maxAlternatives = 1
        let finalTranscript = ''
        recognitionCancelledRef.current = false

        recognition.onresult = (event) => {
            let interim = ''
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const chunk = event.results[i][0].transcript
                if (event.results[i].isFinal) finalTranscript += chunk
                else interim += chunk
            }
            setDraft((finalTranscript + interim).trim())
        }
        // 'aborted' is the one real silent case, it only fires when WE
        // called recognition.abort() ourselves (the user cancelled), so
        // there's nothing to tell them that they don't already know.
        // Everything else, including 'no-speech', now surfaces something.
        // Confirmed live: silently swallowing 'no-speech' made a genuine
        // recognition failure (e.g. an unsupported language, confirmed
        // separately above) look EXACTLY like "you didn't say anything",
        // with zero visible difference between the two, "I don't see any
        // sign that a prompt was sent at all" had no way to be diagnosed.
        recognition.onerror = (event) => {
            if (event.error === 'aborted') return
            setError(
                event.error === 'not-allowed' || event.error === 'service-not-allowed'
                    ? 'Microphone access was denied. Allow microphone permission in your browser to use voice input.'
                    : event.error === 'no-speech'
                        ? "Didn't catch that. Tap the mic and try again."
                        : `Voice input failed (${event.error}). Please try again.`
            )
        }
        // Browsers fire 'onend' automatically once they detect the speaker
        // has stopped talking (a short trailing silence), exactly the
        // "smartly know when the user is done talking" behavior, with no
        // custom silence-detection code needed.
        recognition.onend = () => {
            setIsListening(false)
            recognitionRef.current = null
            const finalText = finalTranscript.trim()
            if (finalText && !recognitionCancelledRef.current) {
                if (voiceModeOpenRef.current) {
                    setVoicePhase('processing')
                    armStillWorkingTimer()
                }
                sendMessage(finalText)
            } else if (voiceModeOpenRef.current) {
                setVoicePhase('idle')
                // No transcript and no error already set (onerror covers the
                // known failure cases above), still don't leave this
                // silent; e.g. the browser can end recognition with neither
                // a result nor an error event at all in some edge cases.
                if (!finalText && !recognitionCancelledRef.current) {
                    setError((prev) => prev || "Didn't catch that. Tap the mic and try again.")
                }
            }
        }
        recognitionRef.current = recognition
        setDraft('')
        setIsListening(true)
        setVoicePhase('listening')
        try {
            recognition.start()
            // No mic-amplitude level meter here anymore, see orbCoreRef's
            // comment above for why. The orb still animates while listening
            // via the CSS-only expanding-ring keyframe (epsilon-orb-
            // listening), just without real amplitude driving the core's
            // pulse.
        } catch (e) {
            setIsListening(false)
            recognitionRef.current = null
            setVoicePhase('idle')
        }
    }

    // Mic click in the composer, opens the full-screen voice conversation
    // (the orb), not just a one-off dictation into the text box.
    const openVoiceMode = () => {
        if (!sttSupported) return
        setError('')
        setVoiceModeOpen(true)
        startListening()
    }

    const closeVoiceMode = () => {
        setVoiceModeOpen(false)
        setVoicePhase('idle')
        stopListening(true)
        stopEpsilonSpeaking()
        clearStillWorkingTimer()
        speakGenerationRef.current += 1 // stale-proofs any interim speak still in flight
    }

    // Tap-to-interrupt, ChatGPT-style: tapping the orb while it's talking
    // cuts it off and starts listening again (barge-in); tapping while
    // listening cancels; tapping while idle starts a turn. Ignored mid
    // 'processing', nothing sensible to interrupt mid tool-call.
    const handleOrbClick = () => {
        if (voicePhase === 'speaking') {
            stopEpsilonSpeaking()
            startListening()
        } else if (voicePhase === 'listening') {
            stopListening(true)
            setVoicePhase('idle')
        } else if (voicePhase === 'idle') {
            startListening()
        }
    }

    // overrideText is passed by three callers now: a typed Enter/Send (undefined,
    // reads draft), a completed voice transcription (startListening's 'onend'
    // below), and the internal auto-fired queued follow-up (the 'done' handling
    // further down). The first two must still queue if a turn is already
    // in flight, checked via sendingRef, not the closed-over `sending` state,
    // since the mic callback's closure can be stale by the time it fires.
    // The auto-fire is different: it already knows 'done' just landed for
    // THIS turn, so it must send unconditionally, skipQueueCheck exists
    // because sendingRef itself is a ref synced by a useEffect, which hasn't
    // necessarily flushed yet by the time this same tick calls it, and
    // without the bypass the queued message would get silently re-queued
    // with nothing left to ever fire it again.
    const sendMessage = async (overrideText, { skipQueueCheck = false } = {}) => {
        const text = (overrideText ?? draft).trim()
        if (!text) return
        if (sendingRef.current && !skipQueueCheck) {
            // Can't inject this into the reply that's already streaming, the
            // API has no such thing, so queue it (appending to anything
            // already queued) and it fires automatically the instant this
            // turn's 'done' event lands, further down. Applies equally to a
            // typed message and a voice-transcribed one (mic onend calls
            // sendMessage the same way Enter does).
            setQueuedFollowUp((prev) => {
                const combined = prev ? `${prev}\n${text}` : text
                queuedFollowUpRef.current = combined
                return combined
            })
            setDraft('')
            return
        }
        setError('')
        setRetryText('')
        setDraft('')
        const now = Date.now()
        setMessages((prev) => [...prev, { role: 'user', text, at: now }, { role: 'assistant', text: '', thinking: '', at: null, streaming: true }])
        setSending(true)
        setToolStatus(null)
        setLiveTokens(0)

        abortControllerRef.current = new AbortController()
        let settled = false

        await streamEpsilonMessage({
            server,
            body: { message: text, style, conversationId: activeConversationId },
            signal: abortControllerRef.current.signal,
            onEvent: (type, data) => {
                if (!mountedRef.current) return
                if (type === 'thinking_delta') {
                    setMessages((prev) => {
                        const lastIdx = prev.length - 1
                        if (!prev[lastIdx]?.streaming) return prev
                        const next = [...prev]
                        next[lastIdx] = { ...next[lastIdx], thinking: (next[lastIdx].thinking || '') + (data.text || '') }
                        return next
                    })
                } else if (type === 'text_delta') {
                    setToolStatus(null)
                    setMessages((prev) => {
                        const lastIdx = prev.length - 1
                        if (!prev[lastIdx]?.streaming) return prev
                        const next = [...prev]
                        next[lastIdx] = { ...next[lastIdx], text: next[lastIdx].text + (data.text || '') }
                        return next
                    })
                } else if (type === 'tool_start') {
                    const label = toolStatusLabel(data.tools?.[0])
                    setToolStatus(label)
                    if (voiceModeOpenRef.current) speakInterim(label)
                } else if (type === 'tool_end') {
                    setToolStatus(null)
                } else if (type === 'usage_update') {
                    setLiveTokens(Number(data.totalTokens || 0))
                } else if (type === 'done') {
                    settled = true
                    setSending(false)
                    setToolStatus(null)
                    setLiveTokens(0)
                    if (data.conversationId) setActiveConversationId(data.conversationId)
                    if (!data.ok) {
                        setMessages((prev) => {
                            const lastIdx = prev.length - 1
                            if (prev[lastIdx]?.streaming) return prev.slice(0, lastIdx)
                            return prev
                        })
                        setError(data.mess || 'Epsilon ran into an error. Please try again.')
                        setRetryText(text)
                        clearStillWorkingTimer()
                        speakGenerationRef.current += 1 // stale-proofs any interim speak still in flight
                        // Don't auto-relisten into an error loop, leave voice
                        // mode open (if it is) with the orb idle so the user
                        // can read/hear the problem and tap to retry.
                        if (voiceModeOpenRef.current) setVoicePhase('idle')
                        return
                    }
                    // An array, not a single value, a request spanning several
                    // locations/vendors in one turn (e.g. "use vendor X for bar1
                    // and vip, vendor Y for kitchen") makes the model call
                    // propose_purchase_order once per location, and each one
                    // needs its own independent confirm button. A single
                    // `pendingPurchaseOrderProposal` used to keep only the last
                    // one, silently dropping the rest (confirmed live: three
                    // proposed, only one ever confirmable).
                    const proposals = []
                    if (data.pendingScriptProposal) {
                        proposals.push({ ...data.pendingScriptProposal, kind: 'script', title: 'Proposed correction', status: 'pending' })
                    }
                    if (Array.isArray(data.pendingPurchaseOrderProposals)) {
                        data.pendingPurchaseOrderProposals.forEach((p) => {
                            proposals.push({ ...p, kind: 'purchase_order', title: 'Proposed purchase order', status: 'pending' })
                        })
                    }
                    // Read-only, no confirm step, a sibling to proposals, not
                    // a variant of it.
                    const report = data.pendingReport || null
                    setMessages((prev) => {
                        const lastIdx = prev.length - 1
                        if (!prev[lastIdx]?.streaming) return prev
                        const next = [...prev]
                        next[lastIdx] = {
                            ...next[lastIdx], text: data.text || next[lastIdx].text, at: Date.now(), streaming: false, proposals, report,
                            // Settled per-turn cost/rate-limit figures, see
                            // runEpsilonTurn's final return in epsilon.js. Shown
                            // as this specific reply's own footer summary
                            // ("this reply used 1.2k tokens, 8.8k left this hour,
                            // resets in 42m") per the user's explicit request to
                            // always know consumption/remaining/reset time.
                            usage: data.usage || null,
                        }
                        return next
                    })
                    if (conversationsLoaded) loadConversations()
                    // The turn is over, no more "still working" nudges, and any
                    // interim status speech still in flight is now stale (its
                    // generation check makes its callbacks no-op from here on).
                    clearStillWorkingTimer()
                    speakGenerationRef.current += 1
                    // Spoken replies: either the standalone "read replies aloud"
                    // toggle (text-mode convenience) or full voice mode (always
                    // speaks, and loops back into listening once done, a real
                    // back-and-forth conversation, not click-mic-every-turn).
                    if (ttsSupported && (autoSpeakEnabled || voiceModeOpenRef.current) && data.text) {
                        speak(data.text, {
                            gender: voicePreference.gender,
                            accent: voicePreference.accent,
                            onStart: () => {
                                setIsSpeaking(true)
                                startSpeakLevelLoop()
                                if (voiceModeOpenRef.current) setVoicePhase('speaking')
                            },
                            onBoundary: bumpSpeakLevel,
                            onEnd: () => {
                                setIsSpeaking(false)
                                stopSpeakLevelLoop()
                                if (voiceModeOpenRef.current) startListening()
                            },
                            onError: () => {
                                setIsSpeaking(false)
                                stopSpeakLevelLoop()
                                if (voiceModeOpenRef.current) setVoicePhase('idle')
                            },
                        })
                    } else if (voiceModeOpenRef.current) {
                        // Voice mode but nothing to speak (empty reply), go
                        // straight back to listening rather than stalling.
                        startListening()
                    }
                }
            },
        })

        if (mountedRef.current && !settled) {
            setSending(false)
            setToolStatus(null)
        }

        // Fire whatever got queued while this turn was streaming, read from
        // the ref (not the `queuedFollowUp` closed-over above, which is
        // stale by now) so this sees updates made mid-stream via setState.
        if (mountedRef.current && queuedFollowUpRef.current) {
            const queued = queuedFollowUpRef.current
            clearQueuedFollowUp()
            sendMessage(queued, { skipQueueCheck: true })
        }
    }

    const CONFIRM_ENDPOINTS = {
        script: 'ai/epsilon/scripts/confirm',
        purchase_order: 'ai/epsilon/purchase-orders/confirm',
    }

    // Updates just the one proposal matching this token, wherever it lives.
    // A message can hold several (see the proposals array built above), so
    // this must patch by token within the array, not replace a single value.
    const updateProposal = (token, patch) => {
        setMessages((prev) => prev.map((m) => (
            Array.isArray(m.proposals) && m.proposals.some((p) => p.token === token)
                ? { ...m, proposals: m.proposals.map((p) => (p.token === token ? { ...p, ...patch } : p)) }
                : m
        )))
    }

    // Purchase-order proposals are deliberately non-expiring and re-runnable
    // server-side (see purchaseAdvisor.js), dismissing one is the only
    // thing that actually removes it, so this tells the server to forget it
    // too, not just hide the card locally. Script-correction proposals stay
    // one-shot/short-lived server-side, so a local-only hide is enough for
    // those (the token naturally expires and was likely already consumed).
    const dismissProposal = async (token, kind) => {
        updateProposal(token, { status: 'dismissed' })
        if (kind === 'purchase_order') {
            fetchServer('POST', { token }, 'ai/epsilon/purchase-orders/dismiss', server).catch(() => {})
        }
    }

    // unitCostOverrides/vendorId only apply to purchase_order, a real order
    // can hold several product lines (keyed by productId) and one editable
    // vendor; the confirm route ignores both for every other proposal kind.
    const confirmProposal = async (token, kind, poEdits) => {
        updateProposal(token, { status: 'running' })
        const body = { token }
        if (kind === 'purchase_order') {
            const lines = poEdits?.preview?.lines || []
            const lineEdits = {}
            lines.forEach((line) => {
                const state = poLineState(poEdits, line)
                lineEdits[line.productId] = { quantity: Number(state.qty), purchaseUom: state.uom, unitCost: Number(state.cost) }
            })
            if (Object.keys(lineEdits).length) body.lineEdits = lineEdits
            if (poEdits?.editedVendorId) body.vendorId = poEdits.editedVendorId
            if (poEdits?.excludedProductIds?.length) body.excludeProductIds = poEdits.excludedProductIds
            const acceptedDate = poEdits?.editedPostingDate ?? poEdits?.preview?.suggestedOrderDate
            if (acceptedDate) body.postingDate = acceptedDate
        }
        // Confirmed live: a request that never gets a response (the backend
        // route used to have no try/catch, so an exception there left the
        // connection hanging with nothing ever sent back) left this stuck on
        // "Running…" forever with zero feedback, the backend is fixed, but
        // this timeout + try/catch is a second, independent guarantee that
        // this specific "stuck" state can never happen again regardless of
        // cause (a slow proxy, a dropped connection, anything else unforeseen).
        let resp
        try {
            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), 30000)
            resp = await fetchServer('POST', body, CONFIRM_ENDPOINTS[kind] || CONFIRM_ENDPOINTS.script, server, controller.signal)
            clearTimeout(timeoutId)
        } catch (e) {
            resp = { err: true, mess: 'That action timed out or the connection was lost. Please try again.' }
        }
        if (!mountedRef.current) return
        if (resp.err || !resp.ok) {
            // Purchase orders stay interactive after a failed run (kind stays
            // pending-equivalent, not a dead end), the user should be able
            // to fix the price/etc and just try again without re-asking
            // Epsilon to propose it from scratch.
            updateProposal(token, { status: kind === 'purchase_order' ? 'pending' : 'error', resultMess: resp.mess || 'That action failed to run.' })
            return
        }
        const resultMess = kind === 'purchase_order'
            ? `Purchase order ${resp.documentNo || ''} created.`
            : 'Applied successfully.'
        // Purchase orders go back to 'pending' (fully interactive, edit
        // price, run again) rather than a terminal 'done'; only Dismiss
        // actually ends this card's life, per the user's explicit ask.
        updateProposal(token, kind === 'purchase_order'
            ? { status: 'pending', resultMess, resultOutput: resp.output }
            : { status: 'done', resultMess, resultOutput: resp.output })
    }

    // exportUtils.js's generatePDF/generateExcel expect columns as
    // {name, reference, numeric?} (see BusinessPartners.js's own callers).
    // A different shape from the {key, label} the report card's own inline
    // table uses, so it's adapted here rather than changing either contract.
    const exportReport = async (report, format) => {
        const columns = (report.tabular?.columns || []).map((col) => ({ name: col.label, reference: col.key }))
        const rows = report.tabular?.rows || []
        const dateRange = report.fromDate && report.toDate ? { startDate: report.fromDate, endDate: report.toDate } : null
        try {
            if (format === 'pdf') {
                await generatePDF(rows, columns, companyInfo, dateRange, report.title || 'Report')
            } else {
                await generateExcel(rows, columns, companyInfo, dateRange, report.title || 'Report')
            }
        } catch (e) {
            setError(`Could not export this report as ${format === 'pdf' ? 'PDF' : 'Excel'}.`)
        }
    }

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            sendMessage()
        }
    }

    const copyMessage = (text, index) => {
        try {
            navigator.clipboard.writeText(text)
            setCopiedIndex(index)
            setTimeout(() => setCopiedIndex((cur) => (cur === index ? null : cur)), 1500)
        } catch (e) { /* clipboard unavailable, silently no-op */ }
    }

    const styleLabel = STYLE_OPTIONS.find((opt) => opt.value === style)?.label || 'Balanced'

    // The small panel's menu. The full-screen view shows the same choices in
    // its side column instead.
    const renderOptionsMenu = () => (
        <div className="epsilon-menu" role="menu" aria-label="Chat options" onMouseLeave={() => setMenuOpen(false)}>
            <button type="button" role="menuitem" className="epsilon-menu-item" onClick={startNewChat}>
                <MdAdd aria-hidden="true" /> Start a new chat
            </button>
            <button type="button" role="menuitem" className="epsilon-menu-item" onClick={() => { setMenuOpen(false); setExpanded(true) }}>
                <MdHistory aria-hidden="true" /> Show past chats
            </button>
            <div className="epsilon-menu-divider" />
            <div className="epsilon-menu-label">How Epsilon answers</div>
            {STYLE_OPTIONS.map((opt) => (
                <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={style === opt.value}
                    className={`epsilon-menu-item ${style === opt.value ? 'is-on' : ''}`}
                    onClick={() => changeStyle(opt.value)}
                >
                    <span className="epsilon-menu-tick" aria-hidden="true">{style === opt.value ? <MdCheck /> : null}</span>
                    <span>{opt.label}</span>
                    <span className="epsilon-menu-note">{opt.note}</span>
                </button>
            ))}
            <div className="epsilon-menu-divider" />
            <button type="button" role="menuitem" className="epsilon-menu-item" onClick={() => { toggleTheme(); setMenuOpen(false) }}>
                {theme === 'dark' ? <MdLightMode aria-hidden="true" /> : <MdDarkMode aria-hidden="true" />}
                {theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            </button>
        </div>
    )

    const renderUsage = (usage) => {
        const tokens = Number(usage.totalTokens || 0)
        return (
            <div className="epsilon-usage-footer">
                <span>
                    {tokens
                        ? `${formatTokens(tokens)} tokens used${usage.naira ? ` (about ₦${usage.naira.toLocaleString()})` : ''}`
                        : 'No tokens used'}
                </span>
                {usage.rateLimitTokensRemaining != null && (
                    <span>{formatTokens(usage.rateLimitTokensRemaining)} left in this window</span>
                )}
                {usage.rateLimitResetAt != null && (
                    <span>Window resets {formatResetIn(usage.rateLimitResetAt)}</span>
                )}
            </div>
        )
    }

    const runLabel = (p) => (p.kind === 'purchase_order' ? 'Create purchase order' : 'Apply this correction')
    const runningLabel = (p) => (p.kind === 'purchase_order' ? 'Creating the purchase order...' : 'Applying the correction...')

    const messagesListJsx = (
        <div className="epsilon-messages" aria-live="polite">
            {/* Waiting, failed and empty are three different answers, so each
                has its own look. An empty chat is only shown once the server
                has said there is nothing. */}
            {!historyLoaded && messages.length === 0 && (
                <Loading label="Loading your chat" rows={3} />
            )}
            {historyLoaded && historyFailed && messages.length === 0 && (
                <LoadFailed onRetry={refreshChat}>This chat could not be loaded. Check your connection, then press Try again.</LoadFailed>
            )}
            {historyLoaded && !historyFailed && messages.length === 0 && (
                <div className="epsilon-welcome">
                    <span className="epsilon-welcome-mark" aria-hidden="true">ε</span>
                    <Empty title="Ask Epsilon">
                        How to do something, why a transaction is blocked, what your figures mean, or a report. Answers only cover what you have access to.
                    </Empty>
                    <div className="epsilon-starters">
                        {STARTERS.map((q) => (
                            <button key={q} type="button" className="epsilon-starter" onClick={() => { setDraft(q); inputRef.current?.focus() }}>{q}</button>
                        ))}
                    </div>
                </div>
            )}
            {messages.map((m, i) => (
                <div key={i} className={`epsilon-bubble-row epsilon-bubble-row-${m.role}`}>
                    <div className={`epsilon-bubble epsilon-bubble-${m.role}`}>
                        {m.role === 'assistant' && m.thinking && (
                            m.streaming && !m.text ? (
                                <div className="epsilon-thinking-live">
                                    <span className="epsilon-thinking-live-label">Thinking...</span>
                                    <div className="epsilon-thinking-live-text">{m.thinking}</div>
                                </div>
                            ) : (
                                <div className="epsilon-thinking-block">
                                    <button
                                        type="button"
                                        className="epsilon-thinking-toggle"
                                        aria-expanded={expandedThinkingIndex === i}
                                        onClick={() => setExpandedThinkingIndex((cur) => (cur === i ? null : i))}
                                    >
                                        {expandedThinkingIndex === i ? <MdExpandMore aria-hidden="true" /> : <MdChevronRight aria-hidden="true" />}
                                        {expandedThinkingIndex === i ? 'Hide the thinking' : 'Show the thinking'}
                                    </button>
                                    {expandedThinkingIndex === i && (
                                        <div className="epsilon-thinking-text">{m.thinking}</div>
                                    )}
                                </div>
                            )
                        )}
                        {m.streaming && !m.text && !m.thinking && !toolStatus && (
                            <span className="epsilon-typing-inline" role="status" aria-label="Epsilon is writing">
                                <span className="epsilon-typing-dot" />
                                <span className="epsilon-typing-dot" />
                                <span className="epsilon-typing-dot" />
                            </span>
                        )}
                        {m.streaming && toolStatus && (
                            <span className="epsilon-tool-status" role="status"><MdBuild aria-hidden="true" /> {toolStatus}</span>
                        )}
                        {m.streaming && liveTokens > 0 && (
                            <span className="epsilon-token-count">{formatTokens(liveTokens)} tokens so far</span>
                        )}
                        {m.role === 'assistant' ? renderMarkdownLite(m.text) : m.text}
                        {m.streaming && m.text ? <span className="epsilon-cursor" /> : null}
                        {(!m.streaming || m.text) && (
                            <div className="epsilon-bubble-footer">
                                {m.at ? <span className="epsilon-bubble-time">{formatTime(m.at)}</span> : null}
                                {!m.streaming && (
                                    <button
                                        type="button"
                                        className="epsilon-copy-btn"
                                        onClick={() => copyMessage(m.text, i)}
                                        aria-label={copiedIndex === i ? 'Copied' : 'Copy this message'}
                                    >
                                        {copiedIndex === i ? <MdCheck aria-hidden="true" /> : <MdContentCopy aria-hidden="true" />}
                                        {copiedIndex === i ? 'Copied' : 'Copy'}
                                    </button>
                                )}
                            </div>
                        )}
                        {/* Tokens used, tokens left and when the window resets, on
                            every finished reply. Which model answered is not shown. */}
                        {!m.streaming && m.role === 'assistant' && m.usage && renderUsage(m.usage)}
                    </div>
                    {Array.isArray(m.proposals) && m.proposals.filter((p) => p.status !== 'dismissed').map((p) => (
                        <div className={`epsilon-proposal-card ${p.kind === 'purchase_order' ? 'epsilon-po-card' : ''}`} key={p.token} data-tour="proposal">
                            <div className="epsilon-proposal-title">{p.title}</div>
                            {p.description && <div className="epsilon-proposal-desc">{p.description}</div>}
                            {p.kind === 'purchase_order' && p.preview && (
                                <div className="epsilon-proposal-desc">
                                    {p.preview.location}
                                </div>
                            )}
                            {p.kind === 'purchase_order' && p.preview && (
                                <label className="epsilon-po-vendor-row">
                                    <span>Vendor</span>
                                    <select
                                        className="ux-input"
                                        value={p.editedVendorId ?? p.preview.vendorId ?? ''}
                                        disabled={p.status !== 'pending'}
                                        onChange={(e) => updateProposal(p.token, { editedVendorId: e.target.value })}
                                    >
                                        {/* Covers both an inferred/matched real vendor with no
                                            _id yet selected here, and a not-yet-created vendor
                                            (newVendorName on the backend), either way, this
                                            shows what will actually be used unless the user
                                            explicitly picks a different real one below. */}
                                        {!p.preview.vendorId && <option value="">{p.preview.vendor}</option>}
                                        {vendorsList.map((v) => (
                                            <option key={v._id} value={v._id}>{v.name}</option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            {p.kind === 'purchase_order' && p.preview && (
                                <label className="epsilon-po-vendor-row">
                                    <span>Order by</span>
                                    <input
                                        type="date"
                                        className="ux-input epsilon-po-date-input"
                                        value={p.editedPostingDate ?? p.preview.suggestedOrderDate ?? p.preview.postingDate ?? ''}
                                        disabled={p.status !== 'pending'}
                                        onChange={(e) => updateProposal(p.token, { editedPostingDate: e.target.value })}
                                    />
                                </label>
                            )}
                            {p.kind === 'purchase_order' && p.preview?.orderDateBasis && (
                                <div className="epsilon-proposal-note">{p.preview.orderDateBasis}</div>
                            )}
                            {p.kind === 'purchase_order' && Array.isArray(p.preview?.lines) && (() => {
                                const excluded = p.excludedProductIds || []
                                const visibleLines = p.preview.lines.filter((line) => !excluded.includes(line.productId))
                                const anyFlagged = visibleLines.some((line) => line.categoryLooksOffForLocation)
                                const locked = p.status !== 'pending'
                                const weeks = poWeeks(p)
                                const setLine = (line, patch) => updateProposal(p.token, {
                                    lineEdits: { ...(p.lineEdits || {}), [line.productId]: { ...(p.lineEdits?.[line.productId] || {}), ...patch } },
                                })
                                // Lines the user has not typed a quantity into follow
                                // the weeks; typed ones keep what was typed.
                                const changeWeeks = (value) => {
                                    const w = Math.min(Math.max(Math.round(Number(value)) || 1, 1), 52)
                                    const next = { ...(p.lineEdits || {}) }
                                    p.preview.lines.forEach((line) => {
                                        if (!hasPlanning(line)) return
                                        const state = poLineState(p, line)
                                        if (state.manual) return
                                        next[line.productId] = { ...(next[line.productId] || {}), qty: poCoverQty(line, w, state.multiple) }
                                    })
                                    updateProposal(p.token, { coverWeeks: w, lineEdits: next })
                                }
                                // A new UOM keeps the same stock and the same price per
                                // base unit: 2 ctn12 becomes 24 pcs, ₦9,600 a carton
                                // becomes ₦800 a piece. Rounded up to whole units.
                                const changeUom = (line, code) => {
                                    const state = poLineState(p, line)
                                    const nextMultiple = poMultiple(line, code)
                                    const perBase = (Number(state.cost) || 0) / (state.multiple || 1)
                                    setLine(line, {
                                        uom: code,
                                        qty: Math.max(1, Math.ceil(((Number(state.qty) || 0) * state.multiple) / nextMultiple)),
                                        cost: round2(perBase * nextMultiple),
                                    })
                                }
                                const states = visibleLines.map((line) => poLineState(p, line))
                                const orderTotal = round2(states.reduce((sum, s) => sum + s.total, 0))
                                const showPlanning = visibleLines.some(hasPlanning)
                                return (
                                    <>
                                        {anyFlagged && (
                                            <div className="epsilon-po-warning-banner" role="alert">
                                                <MdWarningAmber aria-hidden="true" /> A highlighted product's category doesn't match what's normally bought for this location (see Settings &gt; Warehouses), which is usually a stock-tagging mix-up. Remove it if it doesn't belong here.
                                            </div>
                                        )}
                                        {showPlanning && (
                                            <div className="epsilon-po-vendor-row">
                                                <span>Stock for</span>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="52"
                                                    step="1"
                                                    className="epsilon-po-weeks-input"
                                                    value={twoDp(weeks)}
                                                    disabled={locked}
                                                    onChange={(e) => changeWeeks(e.target.value)}
                                                    aria-label="Weeks of stock"
                                                />
                                                <span>{weeks === 1 ? 'week' : 'weeks'} of sales</span>
                                            </div>
                                        )}
                                        <div className="epsilon-po-table-wrap">
                                        <table className="epsilon-po-table">
                                            <thead>
                                                <tr><th>Product</th>{showPlanning && <th>Velocity</th>}<th>Qty</th><th>UOM</th><th>Unit cost (₦)</th><th>Total</th><th /></tr>
                                            </thead>
                                            <tbody>
                                                {visibleLines.map((line, idx) => {
                                                    const state = states[idx]
                                                    const options = poUomOptions(line)
                                                    return (
                                                        <tr key={line.productId} className={line.categoryLooksOffForLocation ? 'epsilon-po-row-warning' : ''}>
                                                            <td title={line.categoryLooksOffForLocation ? `Category: ${line.categoryName || line.category}, not normally bought for this location` : undefined}>
                                                                {line.categoryLooksOffForLocation ? <MdWarningAmber className="epsilon-po-flag" aria-label="Category not usual here" /> : null}{line.productName}
                                                            </td>
                                                            {showPlanning && (
                                                                <td
                                                                    className="epsilon-po-velocity"
                                                                    title={hasPlanning(line) ? `Average over the last 90 days. In stock now: ${line.currentStock} ${line.baseUom}${line.threshold != null ? `, restock level ${line.threshold}` : ''}.` : undefined}
                                                                >
                                                                    {hasPlanning(line) ? `${Number(line.avgDailySales).toLocaleString()} ${line.baseUom}/day` : '-'}
                                                                </td>
                                                            )}
                                                            <td>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="1"
                                                                    className={`epsilon-po-cost-input epsilon-po-qty-input${state.valid ? '' : ' epsilon-po-input-invalid'}`}
                                                                    value={twoDp(state.qty)}
                                                                    disabled={locked}
                                                                    aria-label={`Quantity of ${line.productName}`}
                                                                    onChange={(e) => setLine(line, { qty: e.target.value, manual: true })}
                                                                />
                                                                {state.multiple !== 1 && (
                                                                    <div className="epsilon-po-base-qty">{`= ${state.baseQty.toLocaleString()} ${line.baseUom}`}</div>
                                                                )}
                                                            </td>
                                                            <td>
                                                                <select
                                                                    className="epsilon-po-uom-select"
                                                                    value={state.uom}
                                                                    disabled={locked || options.length < 2}
                                                                    aria-label={`Purchase unit of ${line.productName}`}
                                                                    onChange={(e) => changeUom(line, e.target.value)}
                                                                >
                                                                    {/* The short code keeps the column narrow in the chat
                                                                        panel; the full name is in the tooltip. */}
                                                                    {options.map((o) => (
                                                                        <option key={o.code} value={o.code} title={o.multiple === 1 ? o.name : `${o.name}, ${o.multiple} ${line.baseUom}`}>{o.code}</option>
                                                                    ))}
                                                                </select>
                                                            </td>
                                                            <td>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="0.01"
                                                                    className="epsilon-po-cost-input"
                                                                    value={state.cost ?? ''}
                                                                    disabled={locked}
                                                                    aria-label={`Unit cost of ${line.productName}`}
                                                                    onChange={(e) => setLine(line, { cost: e.target.value })}
                                                                />
                                                            </td>
                                                            <td className="epsilon-po-line-total">{state.total.toLocaleString()}</td>
                                                            <td>
                                                                <button
                                                                    type="button"
                                                                    className="epsilon-po-remove-btn"
                                                                    disabled={p.status !== 'pending'}
                                                                    title="Remove this product from the order"
                                                                    aria-label={`Remove ${line.productName} from the order`}
                                                                    onClick={() => updateProposal(p.token, { excludedProductIds: [...excluded, line.productId] })}
                                                                ><MdClose /></button>
                                                            </td>
                                                        </tr>
                                                    )
                                                })}
                                            </tbody>
                                            <tfoot>
                                                <tr>
                                                    <td colSpan={showPlanning ? 5 : 4}>Total</td>
                                                    <td className="epsilon-po-line-total">{orderTotal.toLocaleString()}</td>
                                                    <td />
                                                </tr>
                                            </tfoot>
                                        </table>
                                        </div>
                                        {/* The table can be wider than the chat panel, so the
                                            total also sits here where it is always in view. */}
                                        <div className="epsilon-po-order-total">
                                            <span>Order total</span>
                                            <strong>{`₦${orderTotal.toLocaleString()}`}</strong>
                                        </div>
                                        {states.some((s) => !s.valid) && (
                                            <div className="epsilon-proposal-note">Every line needs a quantity above zero and a unit cost.</div>
                                        )}
                                        {!visibleLines.length && (
                                            <div className="epsilon-proposal-note">Every product was removed. Dismiss this order, or ask Epsilon to propose it again.</div>
                                        )}
                                    </>
                                )
                            })()}
                            {p.preview?.output && (
                                <pre className="epsilon-proposal-preview">{p.preview.output}</pre>
                            )}
                            {p.note && <div className="epsilon-proposal-note">{p.note}</div>}
                            {/* Purchase orders go back to 'pending' after every run, so
                                the card stays editable and can be run again until it is
                                discarded. */}
                            {p.kind === 'purchase_order' && p.status === 'pending' && p.resultMess && (
                                <div className="epsilon-proposal-status epsilon-proposal-status-done" role="status">
                                    {p.resultMess}
                                </div>
                            )}
                            {p.status === 'pending' && (
                                <div className="epsilon-proposal-actions">
                                    <Button
                                        variant="primary"
                                        small
                                        disabled={p.kind === 'purchase_order' && Array.isArray(p.preview?.lines) && (
                                            (p.excludedProductIds || []).length >= p.preview.lines.length
                                            || p.preview.lines.filter((line) => !(p.excludedProductIds || []).includes(line.productId)).some((line) => !poLineState(p, line).valid)
                                        )}
                                        onClick={() => confirmProposal(p.token, p.kind, p)}
                                    >{runLabel(p)}</Button>
                                    <Button small variant="quiet" onClick={() => dismissProposal(p.token, p.kind)}>Discard</Button>
                                </div>
                            )}
                            {p.status === 'running' && (
                                <div className="epsilon-proposal-status" role="status">{runningLabel(p)}</div>
                            )}
                            {(p.status === 'done' || p.status === 'error') && (
                                <div className={`epsilon-proposal-status ${p.status === 'error' ? 'epsilon-proposal-status-error' : 'epsilon-proposal-status-done'}`} role="status">
                                    {p.resultMess}
                                    {p.status === 'error' && <div className="epsilon-proposal-fix">Ask Epsilon to check the record again, then use the new proposal it gives you.</div>}
                                    {p.resultOutput && <pre className="epsilon-proposal-preview">{p.resultOutput}</pre>}
                                </div>
                            )}
                        </div>
                    ))}
                    {m.report && (
                        <div className="epsilon-report-card" data-tour="report">
                            <div className="epsilon-report-title">{m.report.title || 'Report'}</div>
                            {(m.report.fromDate || m.report.location) && (
                                <div className="epsilon-report-meta">
                                    {m.report.fromDate && m.report.toDate ? `${m.report.fromDate} to ${m.report.toDate}` : ''}
                                    {m.report.fromDate && m.report.location ? ', ' : ''}
                                    {m.report.location || ''}
                                </div>
                            )}
                            {m.report.tabular?.rows?.length ? (
                                <Paged rows={m.report.tabular.rows} label="report rows" size={10}>{(page) => (
                                    <table className="ux-table">
                                        <thead>
                                            <tr>{m.report.tabular.columns.map((col) => <th key={col.key}>{col.label}</th>)}</tr>
                                        </thead>
                                        <tbody>
                                            {page.map((row, rowIdx) => (
                                                <tr key={rowIdx}>
                                                    {m.report.tabular.columns.map((col) => <td key={col.key}>{String(row[col.key] ?? '')}</td>)}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}</Paged>
                            ) : (
                                <Empty>This report has no rows for that period. Ask again with other dates or another place.</Empty>
                            )}
                            {!!m.report.tabular?.rows?.length && (
                                <div className="epsilon-report-actions">
                                    <Button small onClick={() => exportReport(m.report, 'pdf')}><MdPictureAsPdf aria-hidden="true" /> Export as PDF</Button>
                                    <Button small onClick={() => exportReport(m.report, 'excel')}><MdGridOn aria-hidden="true" /> Export as Excel</Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            ))}
            {error && (
                <div className="epsilon-error" role="alert">
                    <MdErrorOutline aria-hidden="true" />
                    <span className="epsilon-error-text">{error}</span>
                    <span className="epsilon-error-actions">
                        {retryText && !sending && (
                            <Button small onClick={() => { const again = retryText; setRetryText(''); sendMessage(again) }}>Send again</Button>
                        )}
                        <Button small variant="quiet" onClick={() => { setError(''); setRetryText('') }}>Close message</Button>
                    </span>
                </div>
            )}
            <div ref={bottomRef} />
        </div>
    )

    const inputRowJsx = (
        <div className="epsilon-input-wrap">
            {queuedFollowUp && (
                <div className="epsilon-queued-chip" role="status">
                    <MdSchedule aria-hidden="true" />
                    <span className="epsilon-queued-chip-label">Sends after this reply:</span>
                    <span className="epsilon-queued-chip-text">{queuedFollowUp}</span>
                    <button
                        type="button"
                        className="epsilon-chip-btn"
                        title="Edit the waiting message"
                        aria-label="Edit the waiting message"
                        onClick={() => {
                            setDraft((prev) => (prev ? `${queuedFollowUp}\n${prev}` : queuedFollowUp))
                            clearQueuedFollowUp()
                            inputRef.current?.focus()
                        }}
                    ><MdEdit /></button>
                    <button
                        type="button"
                        className="epsilon-chip-btn"
                        title="Remove the waiting message"
                        aria-label="Remove the waiting message"
                        onClick={clearQueuedFollowUp}
                    ><MdClose /></button>
                </div>
            )}
            <div className="epsilon-input-row">
                <textarea
                    ref={inputRef}
                    className="epsilon-input"
                    data-tour="composer"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={sending ? 'Add something to send after this reply...' : 'Ask Epsilon a question'}
                    aria-label="Message to Epsilon"
                    rows={1}
                    maxLength={4000}
                />
                {sttSupported && (
                    <button
                        type="button"
                        className="epsilon-round-btn"
                        data-tour="voice"
                        onClick={openVoiceMode}
                        aria-label="Talk to Epsilon"
                        title="Talk to Epsilon"
                    ><MdMic /></button>
                )}
                <button
                    type="button"
                    className="epsilon-round-btn is-send"
                    data-tour="send"
                    onClick={() => sendMessage()}
                    disabled={!draft.trim()}
                    aria-label={sending ? 'Send after this reply' : 'Send'}
                    title={sending ? 'Send after this reply. It goes as soon as Epsilon finishes.' : 'Send'}
                >
                    {sending ? <MdSchedule /> : <MdSend />}
                </button>
            </div>
        </div>
    )

    // Fills whichever container renders it (the collapsed panel or the
    // expanded main pane) rather than the whole screen, position:absolute
    // against that container's own position:relative, not position:fixed.
    // So the rest of the page (and, in expanded mode, the conversation
    // sidebar) stays visible/usable alongside a voice conversation.
    const voiceOverlayJsx = voiceModeOpen && (
        <div className="epsilon-voice-overlay" role="dialog" aria-label="Voice conversation with Epsilon">
            <button type="button" className="epsilon-voice-close" onClick={closeVoiceMode} aria-label="Leave voice mode" title="Leave voice mode"><MdClose /></button>
            <div
                className={`epsilon-orb epsilon-orb-${voicePhase}`}
                onClick={handleOrbClick}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOrbClick() } }}
                role="button"
                tabIndex={0}
                aria-label={voicePhase === 'speaking' ? 'Tap to interrupt' : 'Tap to talk'}
            >
                <span className="epsilon-orb-ring epsilon-orb-ring-1" />
                <span className="epsilon-orb-ring epsilon-orb-ring-2" />
                <span className="epsilon-orb-core" ref={orbCoreRef} />
            </div>
            <div className="epsilon-voice-caption" role="status">
                {voicePhase === 'listening' && (draft || 'Listening...')}
                {voicePhase === 'processing' && (toolStatus || 'Thinking...')}
                {voicePhase === 'speaking' && 'Speaking...'}
                {voicePhase === 'idle' && (error || 'Tap the circle to talk')}
            </div>
            {voicePhase === 'processing' && liveTokens > 0 && (
                <div className="epsilon-voice-status-sub">{formatTokens(liveTokens)} tokens so far</div>
            )}
        </div>
    )

    const chatPages = Math.max(1, Math.ceil(conversations.length / CHATS_PER_PAGE))
    const chatPage = Math.min(chatsPage, chatPages)
    const shownChats = conversations.slice((chatPage - 1) * CHATS_PER_PAGE, chatPage * CHATS_PER_PAGE)

    const sidebarJsx = (
        <div className="epsilon-sidebar">
            <Button variant="primary" className="epsilon-sidebar-new" data-tour="new-chat" onClick={startNewChat}><MdAdd aria-hidden="true" /> Start a new chat</Button>
            <div className="epsilon-sidebar-head" data-tour="past-chats">Past chats</div>
            <div className="epsilon-sidebar-list">
                {!conversationsLoaded && conversations.length === 0 && (
                    <Loading label="Loading past chats" rows={4} />
                )}
                {conversationsLoaded && conversationsFailed && conversations.length === 0 && (
                    <LoadFailed onRetry={() => { setConversationsLoaded(false); loadConversations() }}>Past chats could not be loaded.</LoadFailed>
                )}
                {conversationsLoaded && !conversationsFailed && conversations.length === 0 && (
                    <Empty>No past chats yet. Your chats show here once you send a message.</Empty>
                )}
                {shownChats.map((c) => (
                    <div key={c.conversationId} className={`epsilon-sidebar-item ${c.conversationId === activeConversationId ? 'is-on' : ''}`}>
                        <button
                            type="button"
                            className="epsilon-sidebar-open"
                            aria-current={c.conversationId === activeConversationId ? 'true' : undefined}
                            onClick={() => selectConversation(c.conversationId)}
                        >
                            <span className="epsilon-sidebar-item-title">{c.title || 'New chat'}</span>
                            <span className="epsilon-sidebar-item-time">{formatRelativeTime(c.updatedAt)}</span>
                        </button>
                        <button
                            type="button"
                            className="epsilon-sidebar-item-delete"
                            onClick={(e) => deleteConversation(c.conversationId, e)}
                            title="Delete this chat"
                            aria-label={`Delete the chat ${c.title || 'New chat'}`}
                        ><MdDeleteOutline /></button>
                    </div>
                ))}
            </div>
            {conversations.length > CHATS_PER_PAGE && (
                <nav className="epsilon-sidebar-pager" aria-label="Pages of past chats">
                    <Button small iconOnly variant="quiet" aria-label="Newer chats" title="Newer chats" disabled={chatPage === 1} onClick={() => setChatsPage(chatPage - 1)}><MdChevronLeft /></Button>
                    <span role="status">{(chatPage - 1) * CHATS_PER_PAGE + 1} to {Math.min(chatPage * CHATS_PER_PAGE, conversations.length)} of {conversations.length}</span>
                    <Button small iconOnly variant="quiet" aria-label="Older chats" title="Older chats" disabled={chatPage === chatPages} onClick={() => setChatsPage(chatPage + 1)}><MdChevronRight /></Button>
                </nav>
            )}
            <div className="epsilon-sidebar-footer">
                <div className="epsilon-sidebar-head">How Epsilon answers</div>
                <div className="epsilon-sidebar-style-row" role="radiogroup" aria-label="How Epsilon answers" data-tour="style">
                    {STYLE_OPTIONS.map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={style === opt.value}
                            title={opt.note}
                            className={`epsilon-sidebar-style-btn ${style === opt.value ? 'is-on' : ''}`}
                            onClick={() => changeStyle(opt.value)}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                <Button small className="epsilon-sidebar-theme" data-tour="theme" onClick={toggleTheme}>
                    {theme === 'dark' ? <MdLightMode aria-hidden="true" /> : <MdDarkMode aria-hidden="true" />}
                    {theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                </Button>
            </div>
        </div>
    )

    // The same header in both sizes; only the size button and the menu differ.
    const headerJsx = (
        <div className="epsilon-panel-header">
            <span className="epsilon-head-mark" aria-hidden="true">ε</span>
            <div className="epsilon-panel-title-wrap">
                <span className="epsilon-panel-title">Epsilon</span>
                <span className="epsilon-panel-subtitle">{`AI assistant, ${styleLabel.toLowerCase()} answers`}</span>
            </div>
            <div className="epsilon-header-actions">
                {ttsSupported && isSpeaking && !voiceModeOpen && (
                    <button type="button" className="epsilon-icon-btn" onClick={stopEpsilonSpeaking} aria-label="Stop reading aloud" title="Stop reading aloud"><MdStop /></button>
                )}
                {ttsSupported && (
                    <button
                        type="button"
                        className={`epsilon-icon-btn ${autoSpeakEnabled ? 'is-on' : ''}`}
                        data-tour="read-aloud"
                        onClick={toggleAutoSpeak}
                        aria-pressed={autoSpeakEnabled}
                        aria-label="Read replies aloud"
                        title={autoSpeakEnabled ? 'Replies are read aloud. Press to stop.' : 'Read replies aloud'}
                    >
                        {autoSpeakEnabled ? <MdVolumeUp /> : <MdVolumeOff />}
                    </button>
                )}
                <button type="button" className="epsilon-icon-btn" data-tour="reload" onClick={refreshChat} disabled={isRefreshingChat} aria-label="Reload this chat" title="Reload this chat">
                    <MdRefresh className={isRefreshingChat ? 'epsilon-refresh-spinning' : ''} />
                </button>
                {expanded ? (
                    <button type="button" className="epsilon-icon-btn" data-tour="full-screen" onClick={() => setExpanded(false)} aria-label="Back to the small panel" title="Back to the small panel"><MdCloseFullscreen /></button>
                ) : (
                    <button type="button" className="epsilon-icon-btn" data-tour="full-screen" onClick={() => setExpanded(true)} aria-label="Open full screen" title="Open full screen, with past chats"><MdOpenInFull /></button>
                )}
                {!expanded && (
                    <button
                        type="button"
                        className="epsilon-icon-btn"
                        data-tour="options"
                        onClick={() => setMenuOpen((v) => !v)}
                        aria-label="Chat options"
                        aria-expanded={menuOpen}
                        title="Chat options"
                    ><MdMoreHoriz /></button>
                )}
                <button type="button" className="epsilon-icon-btn" onClick={() => { setOpen(false); setExpanded(false) }} aria-label="Close Epsilon" title="Close Epsilon"><MdClose /></button>
            </div>
            {!expanded && menuOpen && renderOptionsMenu()}
        </div>
    )

    return (
        <div className="epsilon-root ux" data-theme={theme}>
            {open && expanded && (
                <div className="epsilon-overlay" onClick={() => setExpanded(false)}>
                    <div className="epsilon-expanded-shell" role="dialog" aria-label="Epsilon assistant" onClick={(e) => e.stopPropagation()}>
                        {sidebarJsx}
                        <div className="epsilon-expanded-main">
                            {headerJsx}
                            {messagesListJsx}
                            {inputRowJsx}
                            {voiceOverlayJsx}
                        </div>
                    </div>
                </div>
            )}
            {open && !expanded && (
                <div className="epsilon-panel" role="dialog" aria-label="Epsilon assistant">
                    {headerJsx}
                    {messagesListJsx}
                    {inputRowJsx}
                    {voiceOverlayJsx}
                </div>
            )}
            <button
                type="button"
                className="epsilon-launcher"
                onClick={() => setOpen((prev) => !prev)}
                aria-label={open ? 'Close Epsilon' : 'Open Epsilon'}
                title="Epsilon, the AI assistant"
            >
                <span className="epsilon-mark" aria-hidden="true">ε</span>
            </button>
        </div>
    )
}

export default Epsilon
