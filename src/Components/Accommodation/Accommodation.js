import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoCloudUploadOutline, IoDocumentTextOutline, IoDownloadOutline, IoFunnelOutline, IoPersonAdd } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { getQueueSummary, syncPendingChanges } from '../../Resources/offlineSync'
import useOpenApproval from '../../Resources/useOpenApproval'
import { glMissingText, glRecordId } from '../../Resources/glLink'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox'
import { uploadFile, deleteFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { postWithResumability, usePostingOperationProgress } from '../../Resources/postingOperations'
import PaymentReceiptsModal, { useReopenReceipts } from '../DashView/PaymentReceiptsModal'
import ApprovalCallout from '../Shared/ui/ApprovalCallout'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import ListImport from '../Shared/lists/ListImport'
import useWho from '../Inventory/useWho'
import BookingForm from './BookingForm'
import BookingPanel from './BookingPanel'
import PaymentForm from './PaymentForm'
import GuestPanel from './GuestPanel'
import RoomBoard from './RoomBoard'
import StayReport from './StayReport'
import { receiptPdf, registrationPdf, reportPdf } from './stayPdf'
import {
    BOOKING_COLUMNS, FIRST_GUEST_SORT, FIRST_SORT, GUEST_COLUMNS, RECENT_DAYS, STATUS, approvalFor, bookingRow, countOf, daysAgo, guestName, guestPayments,
    guestRow, inOrder, matches, money, nightsBetween, paidOf, payPointLabel, payPointsFrom, roomLabel, roomsFrom, round2, roomsInUse, SHORT_REST, today,
} from './stayFields'
import './AccommodationPage.css'

const NO_FILTERS = { state: '', room: '', guest: '', flag: '' }
const SECTION = 'postaccommodation'
const sheetColumns = (columns) => columns.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' }))
const tzOffset = () => new Date().getTimezoneOffset()

const Accommodation = () => {
    const {
        storePath, fetchServer, server, company, companyRecord, centralCompany, products, paymentMethods, intervalPeriod, allowBacklogs, getSessionStart,
        getEmployees, accommodations, setAccommodations, getAccommodations, customers, setCustomers, getCustomers, getDate,
        setAlert, setAlertState, setAlertTimeout, approvals, getApprovals, postApprovalUpdate, runApprovalWorkFlow, canApproveSection, postsDirectly, approvalWaitsForMe,
        isOwnApproval, paymentReceipts, removeApproval, curApproval, setCurApproval, showApprovalBox, setShowApprovalBox, setApprovalStatus,
        setApprovalMessage, fileSrc,
    } = useContext(ContextProvider)

    const me = companyRecord?.emailid || ''
    const perms = useMemo(() => companyRecord?.permissions || [], [companyRecord?.permissions])
    const admin = companyRecord?.status === 'admin'
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)
    const window0 = currentDayWindow(getSessionStart)
    const isApprover = canApproveSection('accommodation', SECTION)
    // A new payment goes through at once only for the final rank.
    const postsNow = postsDirectly('accommodation', SECTION)
    const seesAll = admin || perms.includes('all') || perms.includes('view_all_accommodation')
    const may = {
        admin,
        work: admin || perms.includes('all') || perms.includes('accommodations'),
        delete: admin,
        group: admin || perms.includes('all') || perms.includes('allow_group_payment'),
        removeReceipt: admin || perms.includes('all') || perms.includes('edit_payment_receipts'),
        report: admin,
        seeRequest: isApprover || seesAll,
    }

    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedGl, from, back, done: doneGl } = useAskedFor('openGlSource')
    const [tab, setTab] = useKept('tab', 'bookings')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [guestSort, setGuestSort] = useKept('guestSort', FIRST_GUEST_SORT)
    const [fromDate, setFromDate] = useKept('from', backlog ? new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA') : window0.start)
    const [toDate, setToDate] = useKept('to', backlog ? today() : window0.end)
    const [boardDay, setBoardDay] = useKept('day', today())
    const [openKey, setOpenKey] = useKept('open', null)
    const [guestKey, setGuestKey] = useKept('guest', null)
    const [paying, setPaying] = useState(false)
    const [booking, setBooking] = useState(null) // { start } while the booking form is open
    const [addingGuest, setAddingGuest] = useState(null) // { draft } while a new guest is written
    const [asking, setAsking] = useState('') // deleteBooking, deleteGuest
    const [reporting, setReporting] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [importing, setImporting] = useState(false)
    const [showReceipts, setShowReceipts] = useState(false)
    useReopenReceipts(() => setShowReceipts(true))
    const [busy, setBusy] = useState(false)
    const [reverseWhy, setReverseWhy] = useState('')
    const [problem, setProblem] = useState('')
    const [syncing, setSyncing] = useState(false)
    const [offline, setOffline] = useState(0)
    const [load, setLoad] = useState({ stays: 'loading', guests: 'loading' })
    const [operationId, setOperationId] = useState(null)
    const progress = usePostingOperationProgress(operationId)
    const glDone = useRef(false)

    const say = (text, state = 'success', ms = 3000) => { setAlertState(state); setAlert(text); setAlertTimeout(ms) }
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)

    useEffect(() => {
        storePath('accommodations')
        document.title = 'Accommodations | Enterprise Compute Central'
    }, [storePath])

    // Without backlog access only the current business day is shown.
    useEffect(() => {
        if (backlog) return
        setFromDate(window0.start)
        setToDate(window0.end)
        // The day's window is read when access changes; listing it would reset typing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [backlog])

    // Older bookings are loaded only when the dates chosen reach back for them,
    // or when guests are looked at, since a guest's totals and payments cover
    // every stay they ever had.
    const oldDates = !!fromDate && fromDate < daysAgo(RECENT_DAYS)
    // Set when a ledger link names a booking older than the recent ones.
    const [linkedOld, setLinkedOld] = useState(false)
    const wantAll = oldDates || tab === 'guests' || !!guestKey || linkedOld
    // The whole history is kept here, apart from App's shared list, because
    // App reloads that list with the recent bookings only whenever it
    // refreshes, which would drop the older stays again.
    const [allStays, setAllStays] = useState(null)
    // Dropped when no longer wanted, so a later visit never shows a stale copy.
    useEffect(() => { if (!wantAll) setAllStays(null) }, [wantAll])
    const loadStays = async (all = wantAll) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        // The whole history is asked for with a filter that every booking
        // meets, never an empty one: App answers an unfiltered read from its
        // own list, which holds the recent bookings only.
        const prop = all ? { createdAt: { $exists: true } } : { createdAt: { $gte: Date.now() - RECENT_DAYS * 864e5 } }
        const resp = await ask('getDocsDetails', { database: name, collection: 'Accommodations', prop }).catch(() => null)
        if (Array.isArray(resp?.record)) {
            if (all) setAllStays(resp.record); else setAccommodations(resp.record)
            setLoad((now) => ({ ...now, stays: 'ready' }))
            return
        }
        // The copy kept on this device, when there is one.
        await getAccommodations(name, all ? 'all' : undefined)
        setLoad((now) => ({ ...now, stays: 'failed' }))
    }
    const loadGuests = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const resp = await ask('getDocsDetails', { database: name, collection: 'Customers', prop: {} }).catch(() => null)
        if (Array.isArray(resp?.record)) { setCustomers(resp.record); setLoad((now) => ({ ...now, guests: 'ready' })); return }
        await getCustomers(name)
        setLoad((now) => ({ ...now, guests: 'failed' }))
    }
    // The button to send offline changes shows only while some are queued.
    const countOffline = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name || !me) return
        try { setOffline((await getQueueSummary(name, me)).pending || 0) } catch { setOffline(0) }
    }
    const refreshAll = () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        countOffline()
        getApprovals(name, companyRecord)
        getEmployees(name, companyRecord)
        loadGuests()
        loadStays()
    }
    useEffect(() => {
        refreshAll()
        const timer = setInterval(refreshAll, intervalPeriod)
        return () => clearInterval(timer)
        // Restarts with the workspace, the refresh period, or when older bookings are wanted.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod, wantAll])

    // An approval the server posted when it was finally approved shows on its booking at once.
    useEffect(() => {
        const refresh = (event) => { if (event.detail?.module === 'accommodation') loadStays() }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, wantAll])

    const rooms = useMemo(() => roomsFrom(products), [products])
    const points = useMemo(() => payPointsFrom(paymentMethods), [paymentMethods])
    const guests = useMemo(() => new Map((customers || []).map((guest) => [guest.i_d, guest])), [customers])
    const stayApprovals = useMemo(() => (approvals || []).filter((appr) => appr.module === 'accommodation' && String(appr.section || '').toLowerCase() === SECTION), [approvals])
    const pending = useMemo(() => stayApprovals.filter((appr) => !appr.approved && !appr.message), [stayApprovals])
    // The payments whose next approval step is this person's, for the banner.
    const forMe = useMemo(() => pending.filter((appr) => approvalWaitsForMe?.(appr)), [pending, approvalWaitsForMe])
    const forMeLinks = useMemo(() => new Set(forMe.map((appr) => String(appr.link))), [forMe])
    // Approved requests are counted for whoever sent them and for admins, as the side menu does.
    const approvedMine = useMemo(() => stayApprovals.filter((appr) => appr.approved && (admin || companyRecord?.access === 'admin' || perms.includes('all') || appr.handlerId === me)), [stayApprovals, admin, companyRecord?.access, perms, me])

    // App's list has the latest copy of recent bookings (live updates land
    // there), so it wins over the full history for the bookings in both.
    const bookings = useMemo(() => {
        if (!wantAll || !allStays) return accommodations || []
        const byKey = new Map(allStays.map((stay) => [String(stay.createdAt), stay]))
        ;(accommodations || []).forEach((stay) => byKey.set(String(stay.createdAt), stay))
        return [...byKey.values()]
    }, [accommodations, allStays, wantAll])
    const allLoaded = !!allStays
    // Staff who may not see every booking get others' bookings without their
    // money (limited, from the server). Those only mark rooms as taken, on the
    // room board and in the clash check of a new booking.
    const known = useMemo(() => bookings.filter((stay) => !stay.limited), [bookings])

    // A payment request whose booking was deleted, or paid in full another
    // way, has nothing left to approve. It used to sit in the count with no
    // booking to open, so those are told apart and can be removed. Bookings
    // older than the page loads are looked up once.
    const [farStays, setFarStays] = useState({})
    const pendingLinks = pending.map((appr) => String(appr.link)).join(',')
    useEffect(() => {
        if (load.stays === 'loading' || !company) return undefined
        const missing = [...new Set(pending.map((appr) => appr.link))]
            .filter((link) => link != null && !bookings.some((stay) => stay.createdAt === link) && !(String(link) in farStays))
        if (!missing.length) return undefined
        let gone = false
        ask('getDocsDetails', { database: company, collection: 'Accommodations', prop: { createdAt: { $in: missing } } }).then((resp) => {
            if (gone || resp?.err || !Array.isArray(resp?.record)) return
            setFarStays((was) => {
                const next = { ...was }
                missing.forEach((link) => { next[String(link)] = resp.record.find((stay) => stay.createdAt === link) || null })
                return next
            })
        }).catch(() => {})
        return () => { gone = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingLinks, bookings, load.stays, company])
    const staleOf = (appr) => {
        const stay = bookings.find((item) => item.createdAt === appr.link) ?? farStays[String(appr.link)]
        if (stay === undefined) return ''
        if (stay === null) return 'deleted'
        return stay.paymentStatus === 'Fully Paid' ? 'paid' : ''
    }
    const stalePending = pending.filter((appr) => staleOf(appr))
    const livePending = pending.filter((appr) => !staleOf(appr))
    const mayClearStale = stalePending.length > 0 && stalePending.every((appr) => admin || isApprover || appr.handlerId === me)
    const [clearing, setClearing] = useState(false)
    const clearStale = async () => {
        setClearing(true)
        let failed = ''
        for (const appr of stalePending) {
            // eslint-disable-next-line no-await-in-loop
            // The same filter removeApproval uses. A bare _id arrives as a
            // string and matches nothing, which the server still reports as
            // removed.
            const resp = await ask('removeDoc', { database: company, collection: 'Approvals', update: { module: appr.module, section: appr.section, createdAt: appr.createdAt, postingDate: appr.postingDate } })
            if (resp?.err) failed = resp.mess || 'A request could not be removed.'
        }
        setClearing(false)
        getApprovals(company, companyRecord)
        setAlertState(failed ? 'error' : 'success')
        setAlert(failed || 'Requests with nothing left to approve were removed.')
        setAlertTimeout(4000)
    }
    const approvalOf = (stay) => approvalFor(stayApprovals, stay)
    const rowOf = (stay) => bookingRow(stay, { guests, who, approval: approvalOf(stay) })

    // What this person sees: the dates chosen, their own bookings unless they
    // may see everyone's, and any booking with a payment request open.
    const visible = useMemo(() => known.filter((stay) => {
        if (stayApprovals.some((appr) => appr.link === stay.createdAt)) return true
        if (!(stay.postingDate >= fromDate && stay.postingDate <= toDate)) return false
        if (filters.guest) return stay.customerId === filters.guest
        return seesAll || stay.employeeId === me
    }), [known, stayApprovals, fromDate, toDate, filters.guest, seesAll, me])
    const rows = useMemo(() => visible.map(rowOf), [visible, guests, stayApprovals, who]) // eslint-disable-line react-hooks/exhaustive-deps
    const shown = useMemo(() => inOrder(rows.filter((row) => matches(may.seeRequest ? row : { ...row, flags: '' }, query)
        && (!filters.state || (filters.state === 'forme' ? forMeLinks.has(row.key) : row.state === filters.state))
        && (!filters.room || row.roomNo === filters.room)
        && (!filters.flag || (filters.flag === 'receipt' ? !!row.usedReceipt && may.seeRequest : row.checked))), sort, BOOKING_COLUMNS), [rows, query, filters, sort, forMeLinks, may.seeRequest])

    const staysOf = useMemo(() => {
        const map = new Map()
        known.forEach((stay) => { if (!map.has(stay.customerId)) map.set(stay.customerId, []); map.get(stay.customerId).push(stay) })
        return map
    }, [known])
    const guestRows = useMemo(() => (customers || []).map((guest) => guestRow(guest, staysOf.get(guest.i_d) || [])), [customers, staysOf])
    const guestsShown = useMemo(() => inOrder(guestRows.filter((row) => matches(row, query)), guestSort, GUEST_COLUMNS), [guestRows, query, guestSort])

    const totals = useMemo(() => {
        const sum = (key) => round2(rows.reduce((total, row) => total + row[key], 0))
        const keys = Object.keys(rooms).filter((key) => key !== SHORT_REST)
        const used = roomsInUse(bookings, today())
        return { amount: sum('amount'), paid: sum('paid'), owed: sum('owed'), owing: rows.filter((row) => row.owed > 0).length, rooms: keys.length, inUse: keys.filter((key) => used[key]).length }
    }, [rows, rooms, bookings])

    const open = openKey ? known.find((stay) => String(stay.createdAt) === String(openKey)) : null
    const openRow = open ? rowOf(open) : null
    const openApproval = open ? approvalOf(open) : null
    const openGuest = guestKey ? (customers || []).find((guest) => String(guest.createdAt ?? guest.i_d) === String(guestKey)) : null

    // From a ledger entry: ?openGlSource=Accommodations:<id> opens that
    // booking. Payment lines carry the booking's id with a suffix (glLink.js),
    // and the booking opens whatever dates the list is filtered to.
    useEffect(() => {
        if (glDone.current === true || !askedGl.startsWith('Accommodations:')) return
        const id = glRecordId(askedGl.slice('Accommodations:'.length))
        const stay = known.find((entry) => String(entry._id) === id)
        if (!stay) {
            // Someone who sees only their own bookings in full gets the others
            // without their money, so the panel cannot show it.
            if (bookings.some((entry) => entry.limited && String(entry._id) === id)) {
                glDone.current = true
                say('That booking was taken by someone else, and you can see only your own bookings in full. Ask a workspace admin for access to all bookings.', 'error', 9000)
                return
            }
            // Older than what is loaded: load everything once and look again.
            // Once everything is in and it is still missing, say so.
            if (glDone.current === 'all') {
                if (allLoaded) { glDone.current = true; say(glMissingText('booking'), 'error', 9000) }
                return
            }
            if (load.stays === 'ready' && !allLoaded) { glDone.current = 'all'; setLinkedOld(true) }
            return
        }
        glDone.current = true
        setTab('bookings')
        setOpenKey(String(stay.createdAt))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedGl, known, load.stays, allLoaded])

    // From the approvals banner or the side menu: the next payment waiting.
    useOpenApproval('accommodation', (approval) => {
        const stay = known.find((item) => item.createdAt === approval.link)
        if (!stay) return false
        setTab('bookings')
        setOpenKey(String(stay.createdAt))
        setProblem('')
        setPaying(true)
    })

    const closeBooking = () => { setOpenKey(null); setPaying(false); setProblem(''); setLinkedOld(false); doneGl() }
    const personLink = (login) => (login ? linkTo('employees', { person: login }, 'Accommodation') : undefined)

    // ---------- bookings ----------
    const postBooking = async (values) => {
        setBusy(true)
        setProblem('')
        const resp = await postWithResumability({ accommodation: values, tzOffset: tzOffset() }, 'accommodations/postAccommodationCharge', server)
        setOperationId(resp.operationId || null)
        setBusy(false)
        if (resp.err || !resp.ok) { setProblem(resp.mess || 'The booking could not be posted. Please try again.'); return }
        setAccommodations([resp.record, ...bookings.filter((stay) => stay.createdAt !== resp.record.createdAt)])
        loadStays()
        setBooking(null)
        say(resp.isDuplicate ? 'This booking was already posted.' : `Booked as ${resp.record.documentNo || 'a new booking'}.`)
        setTab('bookings')
        setOpenKey(String(resp.record.createdAt))
        // A payment taken at the desk is entered straight after, as before.
        setPaying(true)
    }

    // A booking is in the books from the moment it is made, so it is reversed
    // and kept, never deleted. The server reverses its entries and closes any
    // payment request on it (records/reverse).
    const reverseBooking = async () => {
        if (!open) return
        const why = reverseWhy.trim()
        if (why.length < 3) { setProblem('Say why the booking is being reversed.'); return }
        setBusy(true)
        setProblem('')
        const resp = await ask('records/reverse', { database: company, collection: 'Accommodations', id: open._id, createdAt: open.createdAt, reason: why })
        setBusy(false)
        if (resp?.err) { setProblem(resp.mess || 'The booking could not be reversed.'); return }
        setAsking('')
        setReverseWhy('')
        closeBooking()
        loadStays()
        if (openApproval) getApprovals(company, companyRecord)
        say('Booking reversed. It stays in the list, marked Reversed, and the room is free.')
    }

    // ---------- payments ----------
    const postPayment = async (stay, fields) => {
        say('Posting the payment...', 'info', 100000)
        const first = {
            accommodationId: stay._id, createdAt: stay.createdAt, paymentAmount: fields.paymentAmount, paymentDate: fields.paymentDate,
            payPoint: fields.payPoint, paymentReceipt: fields.paymentReceipt, imgId: fields.imgId, viewLink: fields.viewLink, downloadLink: fields.downloadLink,
        }
        const cash = Number(fields.splitCashAmount) || 0
        // The cash part of a split goes in the same call; one payment keeps the old shape.
        const body = cash > 0
            ? { payments: [first, { accommodationId: stay._id, createdAt: stay.createdAt, paymentAmount: cash, paymentDate: fields.paymentDate, payPoint: 'cash', paymentReceipt: 'cash' }] }
            : { payment: first }
        const resp = await postWithResumability({ ...body, tzOffset: tzOffset() }, 'accommodations/postAccommodationPayment', server)
        setOperationId(resp.operationId || null)
        if (resp.err || !resp.ok) { say(resp.mess || 'The payment could not be posted.', 'error', 6000); setProblem(resp.mess || 'The payment could not be posted.'); return }
        removeApproval(company, 'accommodation', SECTION, { createdAt: stay.createdAt, postingDate: stay.postingDate })
        setAccommodations((now) => (now || []).map((entry) => (entry.createdAt === stay.createdAt ? { ...entry, ...resp.record } : entry)))
        loadStays()
        say('Payment posted.')
    }

    const submitPayment = async (fields, group) => {
        if (!open) return
        setProblem('')
        if (!(open.employeeId === me || admin || perms.includes('approve_postaccommodation'))) {
            setProblem('Payments on a booking are taken by whoever made it, an approver or an admin.')
            return
        }
        if (openApproval?.approved && !admin && !perms.includes('allow_accommodation_posts') && !isOwnApproval(openApproval)) {
            setProblem('Whoever sent this payment, or someone allowed to post accommodation payments, posts it.')
            return
        }
        setBusy(true)
        await runApprovalWorkFlow(fields.paymentDate, openApproval, 'accommodation', SECTION, fields, () => postPayment(open, fields), open.createdAt)
        for (const item of group) {
            const theirs = {
                paymentAmount: item.paymentAmount, payPoint: fields.payPoint, paymentReceipt: fields.paymentReceipt, accommodationAmount: item.booking.accommodationAmount,
                imgId: fields.imgId, viewLink: fields.viewLink, downloadLink: fields.downloadLink, createdAt: item.booking.createdAt, paymentDate: fields.paymentDate,
                ...(fields.voidReceipt ? { voidReceipt: fields.voidReceipt } : {}),
            }
            // Each booking is paid on its own record. (The old screen sent the
            // open booking's id with every one of them.)
            // eslint-disable-next-line no-await-in-loop
            await runApprovalWorkFlow(fields.paymentDate, null, 'accommodation', SECTION, theirs, () => postPayment(item.booking, theirs), item.booking.createdAt)
        }
        setBusy(false)
        setPaying(false)
        getApprovals(company, companyRecord)
    }

    const approve = () => {
        if (!openApproval) return
        setCurApproval(openApproval)
        setShowApprovalBox(true)
    }

    const uploadReceipt = async (file) => {
        if (!open || !file) return null
        setBusy(true)
        setProblem('')
        let blob = file
        try {
            if (/heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')) {
                const { default: heic2any } = await import('heic2any')
                blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
            }
            const res = await uploadFile(blob, `${company}/Payment Receipts`, open.createdAt, company, 'Accommodations', server)
            if (res?.mess || !res?.imgId) { setProblem(res?.mess || 'The receipt could not be uploaded.'); return null }
            const stored = { imgId: res.imgId, viewLink: res.viewLink || '', downloadLink: res.downloadLink || '' }
            setAccommodations((now) => (now || []).map((entry) => (entry.createdAt === open.createdAt ? { ...entry, ...stored, receiptLastUploadedBy: me } : entry)))
            say('Receipt uploaded.')
            return stored
        } catch (error) {
            setProblem(`The picture could not be prepared: ${error?.message || error}. Try a JPEG, PNG or PDF.`)
            return null
        } finally {
            setBusy(false)
        }
    }

    const removeReceipt = async (imgId) => {
        if (!open || !imgId) return false
        setBusy(true)
        setProblem('')
        const gone = await deleteFile(imgId, server)
        if (!gone?.success) { setBusy(false); setProblem('The receipt could not be removed. Check the connection and try again.'); return false }
        const cleared = { imgId: null, viewLink: null, downloadLink: null }
        const resp = await ask('updateOneDoc', { database: company, collection: 'Accommodations', prop: [{ createdAt: open.createdAt }, cleared] })
        setBusy(false)
        if (!resp?.updated) { setProblem(resp?.mess || 'The booking still shows the old picture. Reload the page.'); return false }
        setAccommodations((now) => (now || []).map((entry) => (entry.createdAt === open.createdAt ? { ...entry, ...cleared, receiptLastDeletedBy: me } : entry)))
        say('Receipt removed.')
        return true
    }

    // ---------- guests ----------
    const nextGuestId = () => `CO-${(customers || []).reduce((top, guest) => Math.max(top, Number(String(guest.i_d || '').replace(/^CO-/, '')) || 0), 0) + 1}`
    const saveGuest = async (values) => {
        setBusy(true)
        setProblem('')
        if (openGuest && !addingGuest) {
            const resp = await ask('updateOneDoc', { database: company, collection: 'Customers', prop: [{ createdAt: openGuest.createdAt }, values] })
            setBusy(false)
            if (resp?.err || !resp?.updated) { setProblem(resp?.mess || 'The changes could not be saved.'); return }
            setCustomers((now) => (now || []).map((guest) => (guest.createdAt === openGuest.createdAt ? { ...guest, ...values } : guest)))
            loadGuests()
            say('Guest details saved.')
            setGuestKey(null)
            setTimeout(() => setGuestKey(String(openGuest.createdAt)), 0)
            return
        }
        const fresh = { ...values, i_d: nextGuestId(), createdAt: Date.now() }
        const resp = await ask('createDoc', { database: company, collection: 'Customers', update: fresh })
        setBusy(false)
        if (!resp || resp.err) {
            setProblem(resp?.mess || 'The guest could not be added.')
            return
        }
        if (resp?.assigned?.i_d) fresh.i_d = resp.assigned.i_d
        setCustomers([fresh, ...(customers || [])])
        loadGuests()
        say(resp?.assigned?.i_d ? `Guest added as ${fresh.i_d}.` : `Guest added, ${fresh.i_d}.`, 'success', resp?.assigned?.i_d ? 5000 : 3000)
        const draft = addingGuest?.draft
        setAddingGuest(null)
        // Back to the booking that asked for a new guest, with the guest chosen.
        if (draft) setBooking({ start: { ...draft, customerId: fresh.i_d } })
        else { setTab('guests'); setGuestKey(String(fresh.createdAt)) }
    }

    const removeGuest = async () => {
        if (!openGuest) return
        const stays = staysOf.get(openGuest.i_d) || []
        if (stays.length) { setProblem(`${guestName(openGuest)} has ${countOf(stays.length, 'booking', 'bookings')}, so they stay on the list.`); setAsking(''); return }
        setBusy(true)
        setProblem('')
        const resp = await ask('removeDoc', { database: company, collection: 'Customers', update: { createdAt: openGuest.createdAt } })
        setBusy(false)
        if (!resp || resp.err) { setProblem(resp?.mess || 'The guest could not be deleted.'); setAsking(''); return }
        setAsking('')
        setGuestKey(null)
        loadGuests()
        say('Guest deleted.')
    }

    // ---------- other ----------
    const syncOffline = async () => {
        if (!company || !me) return
        setSyncing(true)
        try {
            const results = await syncPendingChanges(company, me, fetchServer, server)
            refreshAll()
            const failed = Array.isArray(results) ? results.filter((result) => result.status === 'error').length : 0
            say(failed ? `${failed} change(s) could not be sent. They are tried again later.` : 'Offline changes sent.', failed ? 'error' : 'success', failed ? 5000 : 2000)
        } catch (error) {
            say('The offline changes could not be sent. Please try again.', 'error', 4000)
        } finally {
            setSyncing(false)
            countOffline()
        }
    }

    const oneGuest = filters.guest ? guests.get(filters.guest) : null
    const reportRows = useMemo(() => {
        if (!reporting) return []
        const inRange = known.filter((stay) => stay.postingDate >= fromDate && stay.postingDate <= toDate)
        if (oneGuest) {
            return inRange.filter((stay) => stay.customerId === oneGuest.i_d).map((stay) => {
                const row = rowOf(stay)
                return { ...row, payment: stay.payPoint ? `${payPointLabel(points, stay.payPoint)}, ${stay.paymentReceipt || '-'}` : '-' }
            }).sort((a, b) => a.posted.localeCompare(b.posted))
        }
        return (customers || []).map((guest) => {
            const theirs = inRange.filter((stay) => stay.customerId === guest.i_d)
            const byRoom = {}
            theirs.forEach((stay) => { byRoom[stay.roomNo] = (byRoom[stay.roomNo] || 0) + nightsBetween(stay.arrivalDate, stay.departureDate) })
            return {
                key: String(guest.createdAt ?? guest.i_d), guest: guestName(guest), phone: guest.phoneNo, byRoom,
                nights: Object.values(byRoom).reduce((sum, n) => sum + n, 0),
                amount: round2(theirs.reduce((sum, stay) => sum + Number(stay.accommodationAmount || 0), 0)),
                paid: round2(theirs.reduce((sum, stay) => sum + paidOf(stay), 0)),
            }
        }).filter((row) => row.nights > 0)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reporting, known, fromDate, toDate, oneGuest, customers, points])

    const exportChoices = [
        { key: 'bookings', sheet: 'Bookings', label: 'The bookings on screen', note: `${countOf(shown.length, 'booking', 'bookings')}, as filtered on screen.`, make: () => ({ columns: [...sheetColumns(BOOKING_COLUMNS), { name: 'guestId', heading: 'Guest ID' }], rows: shown.map((row) => ({ ...row, state: row.stateLabel, flags: may.seeRequest ? row.flags : (row.checked ? 'Checked, waiting for the next approver' : '') })) }) },
        { key: 'guests', sheet: 'Guests', label: 'Every guest', note: `${countOf(guestRows.length, 'guest', 'guests')}, with what each has paid over all their stays.`, make: () => ({ columns: [...sheetColumns(GUEST_COLUMNS), { name: 'address', heading: 'Address' }], rows: guestRows.map((row) => ({ ...row, address: guests.get(row.id)?.address || '' })) }) },
    ]

    // Dates and the filters panel wait for Apply filters. Older bookings
    // load once the applied dates reach back for them (wantAll above).
    const filterDraft = useDraft({ from: fromDate, to: toDate, ...filters })
    const setDate = (which) => (event) => {
        const value = event.target.value
        if (!value) return
        let day = value
        if (!backlog) day = value < window0.start ? window0.start : value > window0.end ? window0.end : value
        filterDraft.set(which, day)
    }
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const { from, to, ...picked } = filterDraft.draft
        if (from > to) { say('The From date is after the To date. Pick a From date on or before the To date.', 'error', 5000); return }
        setFromDate(from)
        setToDate(to)
        setFilters({ ...NO_FILTERS, ...picked })
    }
    const filtered = Object.values(filters).some(Boolean)
    const loading = load.stays === 'loading' && !bookings.length
    const tabs = [
        { key: 'bookings', label: `Bookings${rows.length ? ` (${rows.length})` : ''}` },
        { key: 'rooms', label: 'Rooms' },
        { key: 'guests', label: `Guests${(customers || []).length ? ` (${customers.length})` : ''}` },
    ]
    const otherUnpaid = open ? known.filter((stay) => stay.paymentStatus === 'Make Payment' && stay.createdAt !== open.createdAt).map((stay) => ({ ...stay, guestLabel: guestName(guests.get(stay.customerId), stay.customerId) })) : []
    const progressNote = progress && progress.status === 'in-progress'
        ? `${progress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries' : 'Posting ledger entries'}, ${progress.completed || 0} of ${progress.total || 1}...` : ''

    const dateNote = backlog ? undefined : 'Only the current business day shows without backlog access.'
    const dates = (
        <>
            <label className='stay-date' title={dateNote}><span>From</span><input className='ux-input' type='date' value={filterDraft.draft.from} max={filterDraft.draft.to} min={backlog ? undefined : window0.start} disabled={!backlog} onChange={setDate('from')} /></label>
            <label className='stay-date' title={dateNote}><span>To</span><input className='ux-input' type='date' value={filterDraft.draft.to} min={filterDraft.draft.from} max={backlog ? today() : window0.end} disabled={!backlog} onChange={setDate('to')} /></label>
        </>
    )

    const bookingsBody = () => {
        if (loading) return <Card><Loading label='Loading bookings' rows={6} /></Card>
        if (load.stays === 'failed' && !bookings.length) return <Card><LoadFailed onRetry={() => { setLoad((now) => ({ ...now, stays: 'loading' })); loadStays() }}>The bookings could not be loaded. Check the connection and try again.</LoadFailed></Card>
        return (
            <Card flush>
                {shown.length ? (
                    <Paged rows={shown} label='bookings' keepAs='bookings' resetKey={`${query}|${JSON.stringify(filters)}|${fromDate}|${toDate}|${sort.key}${sort.down}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr>{BOOKING_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key} className={String(openKey) === row.key ? 'is-current' : undefined}>
                                    <td data-label='Booking'><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setPaying(false); setOpenKey(row.key) }}>{row.id}</button></td>
                                    <td data-label='Posted'><span className='ux-date'>{getDate(row.posted)}</span></td>
                                    <td data-label='Room'>{row.room}</td>
                                    <td data-label='Guest'>{row.guestId && guests.get(row.guestId) ? <button type='button' className='ux-row-button' onClick={() => { setProblem(''); setGuestKey(String(guests.get(row.guestId).createdAt ?? row.guestId)) }}>{row.guest}</button> : row.guest}</td>
                                    <td data-label='Arrives'><span className='ux-date'>{getDate(row.arrive)}</span>{row.arriveTime ? <span className='stay-sub'>{row.arriveTime}</span> : null}</td>
                                    <td data-label='Leaves'><span className='ux-date'>{getDate(row.leave)}</span>{row.leaveTime ? <span className='stay-sub'>{row.leaveTime}</span> : null}</td>
                                    <td data-label='Nights' className='is-number'>{row.nights}</td>
                                    <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                    <td data-label='Paid' className='is-number'>{money(row.paid)}</td>
                                    <td data-label='Owed' className='is-number'>{money(row.owed)}</td>
                                    <td data-label='Payment'>
                                        <Tag tone={row.tone}>{row.stateLabel}</Tag>
                                        {row.request && may.seeRequest ? <span className='stay-sub'>{money(row.request.amount)} into {payPointLabel(points, row.request.payPoint)}, receipt {row.request.receipt || '-'}{row.request.cash > 0 ? `, also ${money(row.request.cash)} in cash` : ''}</span> : null}
                                    </td>
                                    <td data-label='Flags'>
                                        <span className='stay-flags'>
                                            {row.usedReceipt && may.seeRequest ? <button type='button' className='stay-flag is-bad' title={`Receipt ${row.usedReceipt.voidReceipt} was already used on ${row.usedReceipt.voidReceiptDate} for ${payPointLabel(points, row.usedReceipt.voidReceiptPoint)}. Opens the receipts report.`} onClick={() => setShowReceipts(true)}>Receipt already used</button> : null}
                                            {row.checked ? <Tag tone='good'>Payment checked</Tag> : null}
                                            {!(row.usedReceipt && may.seeRequest) && !row.checked ? <span className='ux-muted'>-</span> : null}
                                        </span>
                                    </td>
                                    <td data-label='Booked by'>{row.by}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                ) : (
                    <Empty title={rows.length ? 'No booking matches' : 'No bookings in these dates'}>
                        {filtered || query ? <Button small onClick={() => { setFilters(NO_FILTERS); setQuery('') }}>Clear the search and filters</Button>
                            : may.work ? <Button small variant='primary' onClick={() => { setProblem(''); setBooking({ start: {} }) }}>Book a room</Button> : null}
                    </Empty>
                )}
            </Card>
        )
    }

    const guestsBody = () => {
        if (load.guests === 'loading' && !(customers || []).length) return <Card><Loading label='Loading guests' rows={6} /></Card>
        if (load.guests === 'failed' && !(customers || []).length) return <Card><LoadFailed onRetry={() => { setLoad((now) => ({ ...now, guests: 'loading' })); loadGuests() }}>The guests could not be loaded. Check the connection and try again.</LoadFailed></Card>
        return (
            <Card flush>
                {guestsShown.length ? (
                    <Paged rows={guestsShown} label='guests' keepAs='guests' resetKey={`${query}|${guestSort.key}${guestSort.down}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr>{GUEST_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={guestSort} onSort={setGuestSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key} className={String(guestKey) === row.key ? 'is-current' : undefined}>
                                    <td data-label='Guest ID'><button type='button' className='ux-row-button ux-id' onClick={() => { setProblem(''); setGuestKey(row.key) }}>{row.id}</button></td>
                                    <td data-label='Name'><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setGuestKey(row.key) }}>{row.name}</button></td>
                                    <td data-label='Phone'>{row.phone || '-'}</td>
                                    <td data-label='Email'>{row.email || '-'}</td>
                                    <td data-label='Stays' className='is-number'>{row.stays}</td>
                                    <td data-label='Paid' className='is-number'>{money(row.paid)}</td>
                                    <td data-label='Owed' className='is-number'>{money(row.owed)}</td>
                                    <td data-label='Last stay'>{row.last ? <span className='ux-date'>{getDate(row.last)}</span> : '-'}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title={guestRows.length ? 'No guest matches' : 'No guests yet'}>{query ? <Button small onClick={() => setQuery('')}>Clear the search</Button> : may.work ? <Button small variant='primary' onClick={() => { setProblem(''); setAddingGuest({}) }}>Add a guest</Button> : null}</Empty>}
            </Card>
        )
    }

    return (
        <main className='ux stayx'>
            <SectionHead
                title='Accommodation'
                description={loading ? 'Rooms, guests and what they pay. Payments are approved as your approval rules say.' : `${money(totals.amount)} booked from ${getDate(fromDate)} to ${getDate(toDate)}, ${money(totals.owed)} still owed by guests.`}
                actions={(
                    <>
                        {from && !open ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        {offline ? <Button disabled={syncing} onClick={syncOffline}><IoCloudUploadOutline /> {syncing ? 'Sending...' : `Send offline changes (${offline})`}</Button> : null}
                        {may.work ? <Button onClick={() => setExporting(true)} disabled={!rows.length && !guestRows.length}><IoDownloadOutline /> Export</Button> : null}
                        {may.report ? <Button onClick={() => setReporting(true)} disabled={loading}><IoDocumentTextOutline /> {oneGuest ? 'Print guest report' : 'Print report'}</Button> : null}
                        {may.work ? (tab === 'guests'
                            ? <Button variant='primary' onClick={() => { setProblem(''); setAddingGuest({}) }}><IoPersonAdd /> Add a guest</Button>
                            : <Button variant='primary' onClick={() => { setProblem(''); setBooking({ start: {} }) }}><IoAdd /> Book a room</Button>) : null}
                    </>
                )}
            />
            {load.stays === 'failed' && bookings.length ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={() => loadStays()}>Try again</Button>}>The latest bookings could not be loaded, so the copy saved on this device is shown.</Notice></div> : null}
            {openKey && !open && load.stays !== 'loading' ? <div className='ux-message'><Notice tone='warn' title='That booking is not in the dates shown' action={<Button small onClick={() => setOpenKey(null)}>Close</Button>}>It may have been deleted, or it is older than the bookings loaded. Set an earlier From date to look for it.</Notice></div> : null}

            {stalePending.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(stalePending.length, 'payment request has', 'payment requests have')} nothing left to approve`}
                        action={mayClearStale ? <Button small disabled={clearing} onClick={clearStale}>{clearing ? 'Removing...' : 'Remove these requests'}</Button> : null}>
                        {[
                            stalePending.filter((appr) => staleOf(appr) === 'deleted').length ? `${countOf(stalePending.filter((appr) => staleOf(appr) === 'deleted').length, 'is', 'are')} for a booking that was deleted` : '',
                            stalePending.filter((appr) => staleOf(appr) === 'paid').length ? `${countOf(stalePending.filter((appr) => staleOf(appr) === 'paid').length, 'is', 'are')} for a booking already paid in full` : '',
                        ].filter(Boolean).join(', ')}. {stalePending.map((appr) => `sent ${appr.postingDate || ''} by ${who(appr.handlerId)}`).join('; ')}.{mayClearStale ? '' : ' An admin, an approver of accommodation payments or the person who sent them can remove them.'}
                    </Notice>
                </div>
            ) : null}
            <div className='ux-stats'>
                <Stat label='Rooms in use today' value={totals.rooms ? `${totals.inUse} of ${totals.rooms}` : '-'} loading={loading} note={totals.rooms ? `${Math.round((totals.inUse / totals.rooms) * 100)}% full` : 'No rooms set up'} onOpen={() => { setBoardDay(today()); setTab('rooms') }} openLabel='See the rooms' />
                {/* Front desk screens can face guests, so booking money stays with admins. */}
                {admin ? <Stat label='Booked' value={money(totals.amount)} loading={loading} note={`${countOf(rows.length, 'booking', 'bookings')}, ${money(totals.paid)} paid`} /> : null}
                {admin ? <Stat label='Still owed by guests' value={money(totals.owed)} loading={loading} tone={totals.owed > 0 ? 'warn' : ''} note={totals.owing ? countOf(totals.owing, 'booking', 'bookings') : 'Nothing owed'} onOpen={totals.owing ? () => { setTab('bookings'); setFilters({ ...NO_FILTERS, guest: filters.guest, state: 'unpaid' }); setFiltersOpen(true) } : undefined} openLabel='Show the unpaid bookings' /> : null}
                <Stat label='Payment approvals' value={countOf(livePending.length, 'waiting', 'waiting')} tone={livePending.length ? 'warn' : ''} note={approvedMine.length ? `${approvedMine.length} approved, not yet posted` : 'For approval'} onOpen={livePending.length || approvedMine.length ? () => { setTab('bookings'); setFilters({ ...NO_FILTERS, state: livePending.length ? 'waiting' : 'approved' }); setFiltersOpen(true) } : undefined} openLabel='Show the payments for approval' />
            </div>

            <ApprovalCallout
                module='Accommodation'
                items={[{ key: 'payments', label: forMe.length === 1 ? 'accommodation payment' : 'accommodation payments', count: forMe.length, open: 'Open the payments for you', onOpen: () => { setTab('bookings'); setQuery(''); setFilters({ ...NO_FILTERS, state: 'forme' }); setFiltersOpen(true) } }]}
            />
            <Tabs label='Accommodation sections' items={tabs} value={tab} onChange={setTab} />
            {tab === 'bookings' ? (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label='Search by booking, guest, room or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                        {dates}
                        <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><IoFunnelOutline /> Filters</Button>
                        <SortSelect label='Sort bookings' columns={BOOKING_COLUMNS} sort={sort} onSort={setSort} />
                        <ApplyFilters changed={filterDraft.changed} busy={wantAll && load.stays === 'loading'} onApply={applyFilters} clearable={filtered || !!query} onClear={() => { setFilters(NO_FILTERS); setQuery('') }} />
                        <span className='ux-count' role='status'>{`${countOf(shown.length, 'booking', 'bookings')} of ${rows.length}`}</span>
                    </div>
                    {filtersOpen ? (
                        <div className='ux-filters'>
                            <Field label='Payment'>
                                <select name='state' value={filterDraft.draft.state} onChange={onFilter}>
                                    <option value=''>Any</option>
                                    {forMe.length || filters.state === 'forme' ? <option value='forme'>Waiting for your approval</option> : null}
                                    {Object.values(STATUS).map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}
                                </select>
                            </Field>
                            <Field label='Flags'>
                                <select name='flag' value={filterDraft.draft.flag} onChange={onFilter}>
                                    <option value=''>Any</option>
                                    {may.seeRequest ? <option value='receipt'>Receipt already used</option> : null}
                                    <option value='checked'>Payment checked, waiting for the next approver</option>
                                </select>
                            </Field>
                            <Field label='Room'><select name='room' value={filterDraft.draft.room} onChange={onFilter}><option value=''>Any room</option>{Object.keys(rooms).map((key) => <option key={key} value={key}>{roomLabel(key)}</option>)}</select></Field>
                            {admin ? (
                                <Field label='Guest' hint='Also what the report covers.'>
                                    <select name='guest' value={filterDraft.draft.guest} onChange={onFilter}>
                                        <option value=''>All guests</option>
                                        {[...(customers || [])].sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''))).map((guest) => <option key={guest.i_d} value={guest.i_d}>{guestName(guest)}</option>)}
                                    </select>
                                </Field>
                            ) : null}
                        </div>
                    ) : null}
                    {oldDates ? <p className='ux-note stay-note'>Every booking is loaded, because the dates reach back more than {RECENT_DAYS} days.</p> : null}
                    {bookingsBody()}
                </>
            ) : null}
            {tab === 'rooms' ? (
                <RoomBoard
                    rooms={rooms}
                    bookings={bookings}
                    guests={guests}
                    day={boardDay}
                    onDay={setBoardDay}
                    mayBook={may.work}
                    onOpen={(key) => { setProblem(''); setPaying(false); setOpenKey(key) }}
                    onBook={(roomNo) => { setProblem(''); setBooking({ start: { roomNo } }) }}
                    getDate={getDate}
                />
            ) : null}
            {tab === 'guests' ? (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label='Search by name, ID, phone or email' value={query} onChange={(event) => setQuery(event.target.value)} />
                        <SortSelect label='Sort guests' columns={GUEST_COLUMNS} sort={guestSort} onSort={setGuestSort} />
                        {may.work ? <Button onClick={() => setImporting(true)}><IoCloudUploadOutline /> Import from Excel</Button> : null}
                        {query ? <Button variant='quiet' onClick={() => setQuery('')}>Clear</Button> : null}
                        <span className='ux-count' role='status'>{`${countOf(guestsShown.length, 'guest', 'guests')} of ${guestRows.length}`}</span>
                    </div>
                    {!allLoaded && load.stays !== 'failed' ? <p className='ux-note stay-note' role='status'>Loading every booking, so the stays, paid and owed figures cover each guest's whole history...</p> : null}
                    {load.stays === 'failed' ? <p className='ux-note stay-note'>Older bookings could not be loaded, so the figures may leave some stays out.</p> : null}
                    {guestsBody()}
                </>
            ) : null}

            {open && !paying && !booking && !openGuest ? (
                <BookingPanel
                    booking={open}
                    row={openRow}
                    guest={guests.get(open.customerId)}
                    approval={openApproval}
                    points={points}
                    may={{ reverse: may.delete, pay: may.work, approve: isApprover, seeRequest: may.seeRequest }}
                    who={who}
                    busy={busy}
                    problem={problem}
                    progress={progressNote}
                    fileSrc={fileSrc}
                    from={from}
                    onBack={back}
                    onOpenGuest={() => { const guest = guests.get(open.customerId); if (guest) { setProblem(''); setGuestKey(String(guest.createdAt ?? guest.i_d)) } }}
                    onOpenPerson={personLink(open.employeeId)}
                    onPay={() => { setProblem(''); setPaying(true) }}
                    onOpenApproval={() => { setProblem(''); setPaying(true) }}
                    onReverse={() => { setProblem(''); setReverseWhy(''); setAsking('reverseBooking') }}
                    onRegistration={() => registrationPdf({ booking: open, guest: guests.get(open.customerId), companyRecord, centralCompany, getDate })}
                    onReceipt={() => receiptPdf({ booking: open, guest: guests.get(open.customerId), companyRecord, centralCompany, points, who, getDate })}
                    onShowReceipts={() => setShowReceipts(true)}
                    onClose={closeBooking}
                    getDate={getDate}
                />
            ) : null}
            {open && paying ? (
                <PaymentForm
                    key={`${open.createdAt}-${openApproval?.createdAt || 'new'}`}
                    booking={open}
                    guestLabel={openRow.guest}
                    approval={openApproval}
                    points={points}
                    otherUnpaid={otherUnpaid}
                    may={{ admin, group: may.group, removeReceipt: may.removeReceipt, postApproved: admin || perms.includes('allow_accommodation_posts') || (openApproval ? isOwnApproval(openApproval) : false) }}
                    postsNow={postsNow}
                    isApprover={isApprover}
                    paymentReceipts={paymentReceipts}
                    minDay={window0.start}
                    mayBackdate={backlog}
                    busy={busy}
                    problem={problem}
                    progress={progressNote}
                    fileSrc={fileSrc}
                    onUpload={uploadReceipt}
                    onRemoveReceipt={removeReceipt}
                    onShowReceipts={() => setShowReceipts(true)}
                    onSubmit={submitPayment}
                    onApprove={approve}
                    onBack={() => { setProblem(''); setPaying(false) }}
                    onClose={closeBooking}
                    getDate={getDate}
                />
            ) : null}
            {booking ? (
                <BookingForm
                    start={booking.start}
                    rooms={rooms}
                    guests={customers || []}
                    bookings={bookings}
                    me={{ id: me, label: who(me) }}
                    mayBackdate={backlog}
                    minDay={window0.start}
                    busy={busy}
                    problem={problem}
                    onAddGuest={(draft) => { setProblem(''); setBooking(null); setAddingGuest({ draft }) }}
                    onSave={postBooking}
                    onClose={() => { setProblem(''); setBooking(null) }}
                    getDate={getDate}
                />
            ) : null}
            {addingGuest ? (
                <GuestPanel
                    guest={null}
                    guests={customers || []}
                    may={{}}
                    busy={busy}
                    problem={problem}
                    backLabel={addingGuest.draft ? 'Back to the booking' : ''}
                    onBack={() => { setProblem(''); setBooking({ start: addingGuest.draft }); setAddingGuest(null) }}
                    onSave={saveGuest}
                    onClose={() => { setProblem(''); setAddingGuest(null) }}
                    getDate={getDate}
                />
            ) : null}
            {openGuest && !addingGuest && !booking && !paying ? (
                <GuestPanel
                    key={String(guestKey)}
                    guest={openGuest}
                    guests={customers || []}
                    rows={(staysOf.get(openGuest.i_d) || []).map(rowOf).sort((a, b) => b.at - a.at)}
                    payments={guestPayments(staysOf.get(openGuest.i_d) || [])}
                    points={points}
                    complete={allLoaded}
                    may={{ edit: may.work, delete: may.delete, book: may.work }}
                    busy={busy}
                    problem={problem}
                    backLabel={open ? `Back to ${open.documentNo || 'the booking'}` : ''}
                    onBack={() => { setProblem(''); setGuestKey(null) }}
                    onSave={saveGuest}
                    onDelete={() => { setProblem(''); setAsking('deleteGuest') }}
                    onBook={() => { setProblem(''); setGuestKey(null); setBooking({ start: { customerId: openGuest.i_d } }) }}
                    onOpenBooking={(key) => { setProblem(''); setGuestKey(null); setPaying(false); setTab('bookings'); setOpenKey(key) }}
                    onClose={() => { setProblem(''); setGuestKey(null) }}
                    getDate={getDate}
                />
            ) : null}

            {asking === 'reverseBooking' && open ? (
                <Dialog title={`Reverse ${open.documentNo || 'this booking'}?`} onClose={() => setAsking('')} onSubmit={reverseBooking} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={busy || reverseWhy.trim().length < 3}>{busy ? 'Reversing...' : 'Reverse booking'}</Button></>}>
                    {problem ? <Notice tone='warn' title='Not reversed'>{problem}</Notice> : null}
                    <p>{roomLabel(open.roomNo)} for {openRow.guest}, {money(open.accommodationAmount)}. Reversing entries are posted for the charge{Number(open.paymentAmount) > 0 ? ` and the ${money(open.paymentAmount)} paid` : ''}. The booking stays, marked Reversed, and the room is free again. A stay charged to staff cannot be reversed until that is settled.</p>
                    {openApproval ? <p>The payment request on it is closed too.</p> : null}
                    <Field label='Why it is reversed'>
                        <textarea className='ux-input' rows={3} maxLength={500} value={reverseWhy} onChange={(e) => setReverseWhy(e.target.value)} placeholder='For example: the guest cancelled before arriving' />
                    </Field>
                </Dialog>
            ) : null}
            {asking === 'deleteGuest' && openGuest ? (
                <Dialog title={`Delete ${guestName(openGuest)}?`} onClose={() => setAsking('')} onSubmit={removeGuest} footer={<><Button onClick={() => setAsking('')}>Keep them</Button><Button variant='danger' type='submit' disabled={busy}>{busy ? 'Deleting...' : 'Delete guest'}</Button></>}>
                    <p>They leave the guest list. A guest with bookings cannot be deleted. This cannot be undone.</p>
                </Dialog>
            ) : null}

            {reporting ? (
                <StayReport
                    summary={reportRows}
                    oneGuest={oneGuest}
                    rooms={rooms}
                    fromDate={fromDate}
                    toDate={toDate}
                    onDownload={() => reportPdf({ summary: reportRows, oneGuest, rooms, fromDate, toDate, companyRecord, centralCompany, getDate })}
                    onClose={() => setReporting(false)}
                    getDate={getDate}
                />
            ) : null}
            {exporting ? <SheetExport title='Export' file={today()} choices={exportChoices} onClose={() => setExporting(false)} /> : null}
            {importing ? (
                <ListImport
                    path='guests'
                    ask={ask}
                    words={{
                        sheet: 'Guests', one: 'guest', many: 'guests', leftOut: 'Guests left out',
                        title: 'Import guests from Excel', subtitle: 'Add new guests, or change the details of guests already on the list.',
                        steps: 'Download the template, put one guest on each row and save it. Keep a guest\'s ID to change them; leave it blank for a new guest.',
                        details: 'guest details', twice: 'Rows already saved are not added twice.',
                        added: (result) => `${countOf(result.added, 'guest', 'guests')} added${result.updated ? `, ${countOf(result.updated, 'guest', 'guests')} changed` : ''}.`,
                    }}
                    onDone={loadGuests}
                    onClose={() => setImporting(false)}
                />
            ) : null}
            <PaymentReceiptsModal open={showReceipts} onClose={() => setShowReceipts(false)} paymentReceipts={paymentReceipts} />
            {showApprovalBox ? (
                <ApprovalBox
                    onClose={() => { setShowApprovalBox(false); setApprovalStatus(false); setApprovalMessage('') }}
                    module='accommodation'
                    section={SECTION}
                    postApprovalUpdate={() => postApprovalUpdate(company, 'accommodation', SECTION, curApproval)}
                />
            ) : null}
        </main>
    )
}

export default withPlace(Accommodation)
