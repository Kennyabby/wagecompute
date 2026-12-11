import './Accommodation.css'
// import './AccommodationEnterprise.css'
import PaymentReceiptsModal from '../DashView/PaymentReceiptsModal'
import heic2any from "heic2any";
import { useState, useEffect, useContext, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { syncPendingChanges } from '../../Resources/offlineSync';
import ContextProvider from '../../Resources/ContextProvider'
import { currentDayWindow } from '../../Resources/viewWindow'
import ApprovalDatesPanel from '../../Resources/ApprovalDatesPanel/ApprovalDatesPanel';
import { FaReceipt } from "react-icons/fa";
import AccommodationReceipt from './AccommodationReport/AccommodationReceipt';
import AccommodationReport from './AccommodationReport/AccommodationReport';
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox';
import { uploadFile, deleteFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi';
import { FaTableCells } from "react-icons/fa6";
import Notify from '../../Resources/Notify/Notify';
import { MdAdd, MdArrowBack } from "react-icons/md";
import { postWithResumability, usePostingOperationProgress } from '../../Resources/postingOperations';

const Accommodation = () => {
    const { storePath,
        fetchServer, paymentMethods,
        server, intervalPeriod,
        companyRecord, products, company, allowBacklogs, getSessionStart,
        employees, getEmployees,
        accommodations, setAccommodations, getAccommodations, customers, setCustomers, getCustomers,
        getDate, showApprovalBox, setShowApprovalBox,
        alert, alertState, alertTimeout, actionMessage,
        setAlert, setAlertState, setAlertTimeout, setActionMessage,
        approvals, getApprovals, postApprovalUpdate, runApprovalWorkFlow, canApproveSection, isOwnApproval,
        paymentReceipts, removeApproval, curApproval, setCurApproval, setApprovalStatus, setApprovalMessage,
        fileSrc,
    } = useContext(ContextProvider)

    const [showReport, setShowReport] = useState(false)
    const [showReceipt, setShowReceipt] = useState(false)
    const [showReceiptsModal, setShowReceiptsModal] = useState(false)
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
    const [reportSales, setReportSales] = useState(null)
    const [saleFrom, setSaleFrom] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 2).toISOString().slice(0, 10))
    const [saleTo, setSaleTo] = useState(new Date(Date.now()).toISOString().slice(0, 10))
    const [accommodationCustomer, setAccommodationCustomer] = useState('')
    const [deleteCount, setDeleteCount] = useState(0)
    const [salesOpts, setSalesOpts] = useState('accommodation')
    const [salesOpts1, setSalesOpts1] = useState('accommodation')

    const [accommodationApprovals, setAccommodationApprovals] = useState([])
    const [isApproverByRole, setIsApprover] = useState(false)
    // The same rule the posting itself follows (see getApprovalConfig in
    // App.js), so the button never says one thing and does another.
    const isApprover = isApproverByRole || canApproveSection('accommodation', 'postaccommodation')
    // Split, badge-facing counterparts to accommodationApprovals (left
    // untouched, it's used for per-booking link matching elsewhere).
    // Approved is visible only to whoever raised the request or an admin,
    // matching SideNav's green-badge visibility rule.
    const [accommodationPending, setAccommodationPending] = useState([])
    const [accommodationApproved, setAccommodationApproved] = useState([])

    
    const [accommodationStatus, setAccommodationStatus] = useState('Post Accommodation')
    const [fillmode, setFillMode] = useState('')
    const [customerStatus, setCustomerStatus] = useState('Add Customer')
    const [postingDate, setPostingDate] = useState(new Date(Date.now()).toISOString().slice(0, 10))
    const [curAccommodation, setCurAccomodation] = useState(null)
    const [curCustomer, setCurCustomer] = useState(null)

    // Deep-link from the General Ledger table (Journals module):
    // ?openGlSource=Accommodations:<accommodationId> auto-opens that record's
    // existing view panel once it's loaded. glDeepLinkAppliedRef stops this
    // from re-fighting the user if they navigate away from the record.
    const location = useLocation()
    const glDeepLinkAppliedRef = useRef(false)
    const [glDeepLinkTargetKey, setGlDeepLinkTargetKey] = useState(null)
    const accommodationCardRefs = useRef({})
    useEffect(() => {
        if (glDeepLinkAppliedRef.current) return;
        const params = new URLSearchParams(location.search)
        const openGlSource = params.get('openGlSource') || ''
        if (!openGlSource.startsWith('Accommodations:')) return;
        const targetId = openGlSource.split(':')[1]
        const match = (accommodations || []).find((a) => String(a._id) === String(targetId))
        if (match) {
            glDeepLinkAppliedRef.current = true
            handleAccommodationViewClick(match)
            setGlDeepLinkTargetKey(match.createdAt)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accommodations])

    // Runs after every render (no dep array) until the target card's ref
    // shows up, since the list only renders once accommodations is loaded.
    // No dependency list on purpose: it runs after each render until the target
    // row has been drawn (it may load later than the jump), then clears the
    // target, which stops it. With a list, a late row would never scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!glDeepLinkTargetKey) return;
        const el = accommodationCardRefs.current[glDeepLinkTargetKey]
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('gl-deep-link-highlight')
        setTimeout(() => el.classList.remove('gl-deep-link-highlight'), 2500)
        setGlDeepLinkTargetKey(null)
    })
    const [unPaidAccommodations, setUnPaidAccommodations] = useState([])
    const [selectedUnPaidAccommodations, setSelectedUnPaidAccommodations] = useState([])
    const [curSelectedUnPaidAccommodation, setCurSelectedUnPaidAccommodation] = useState('')
    const [curPaymentAmount, setCurPaymentAmount] = useState(0)
    // Split-bill: the main Payment Amount/Payment Point/Receipt fields above
    // still cover one payment method (unchanged), this is an ADDITIONAL
    // cash leg paid at the same time, so one booking's payment can be split
    // across cash + a bank/other method in a single submission instead of
    // requiring two separate "Make Payment" round trips.
    const [splitCashAmount, setSplitCashAmount] = useState('')
    const [payPoints, setPayPoints] = useState({})
    const [rooms, setRooms] = useState({})
    const [postingOperationId, setPostingOperationId] = useState(null)
    const postingProgress = usePostingOperationProgress(postingOperationId)

    // ==========================================
    // HOSPITALITY DASHBOARD STATES
    // ==========================================

    // const [roomBoard, setRoomBoard] = useState({})
    // const [occupancyStats, setOccupancyStats] = useState({
    //     totalRooms: 0,
    //     occupiedRooms: 0,
    //     availableRooms: 0,
    //     reservedRooms: 0,
    //     dirtyRooms: 0,
    //     occupancyRate: 0,
    //     expectedCheckIns: 0,
    //     expectedCheckOuts: 0
    // })

    // const [roomStatusFilter, setRoomStatusFilter] = useState('all')
    // // ==================================
    // // GROUP BOOKINGS
    // // ==================================

    // const [selectedRooms, setSelectedRooms] =useState([])
    // const [bookingType, setBookingType] =useState('individual')
    // const [groupName, setGroupName] =useState('')

    const defaultCustomerFields = {
        i_d: '',
        fullName: '',
        address: '',
        email: '',
        phoneNo: '',
        stateOfOrigin: '',
        localGovernmentArea: '',
    }

    const defaultAccommodationFields = {
        employeeId: companyRecord.emailid,
        customerId: '',
        arrivalDate: new Date(Date.now()).toISOString().slice(0, 10),
        departureDate: '',
        arrivalTime: '',
        departureTime: '',
        roomNo: '',
        accommodationAmount: '',
        paymentStatus: 'Make Payment',
        paymentAmount: 0,
        payPoint: '',
        paymentReceipt: ''
    }

    const [accommodationFields, setAccommodationFields] = useState({ ...defaultAccommodationFields })
    const [customerFields, setCustomerFields] = useState({
        ...defaultCustomerFields
    })
    const [isView, setIsView] = useState(false)
    const [isSyncing, setIsSyncing] = useState(false)
    const [imageUpload, setImageUpload] = useState(null)
    const [uploadingReceipt, setUploadingReceipt] = useState(false)
    const [deletingReceipt, setDeletingReceipt] = useState(false)

    const buildPaymentHistoryEntry = (record) => {
        const amount = Number(record?.paymentAmount || 0)
        if (!(amount > 0) || !record?.payPoint) return null

        return {
            id: `${record.createdAt || Date.now()}-${record.payPoint}-${amount}`,
            paymentDate: record.postingDate || postingDate || new Date(Date.now()).toISOString().slice(0, 10),
            paymentAmount: amount,
            payPoint: record.payPoint,
            paymentReceipt: record.paymentReceipt || '',
            imgId: record.imgId || null,
            viewLink: record.viewLink || null,
            downloadLink: record.downloadLink || null,
            postedBy: companyRecord?.emailid || '',
            createdAt: Date.now()
        }
    }
//     const toggleRoomSelection = (
//     roomName
// ) => {

//     setSelectedRooms(prev => {

//             const exists =
//                 prev.includes(roomName)

//             if (exists) {

//                 return prev.filter(
//                     r => r !== roomName
//                 )

//             }

//             return [
//                 ...prev,
//                 roomName
//             ]

//         })

//     }

//     const isRoomAvailable = (
//         roomName,
//         arrivalDate,
//         departureDate
//     ) => {

//         const arrival =
//             new Date(arrivalDate)
//                 .getTime()

//         const departure =
//             new Date(departureDate)
//                 .getTime()

//         const conflictingBooking =
//             accommodations.find(acc => {

//                 const rooms =
//                     acc.roomNos ||
//                     [acc.roomNo]

//                 if (
//                     !rooms.includes(roomName)
//                 ) {
//                     return false
//                 }

//                 const bookedArrival =
//                     new Date(
//                         acc.arrivalDate
//                     ).getTime()

//                 const bookedDeparture =
//                     new Date(
//                         acc.departureDate
//                     ).getTime()

//                 return (
//                     arrival <= bookedDeparture &&
//                     departure >= bookedArrival
//                 )

//             })

//         return !conflictingBooking

//     }

    useEffect(() => {
        storePath('accommodations')
        document.title = 'Accommodations | Enterprise Compute Central'
    }, [storePath])

    useEffect(()=>{
        const rms = {}
        if (products.length){
            products.forEach((product, i)=>{
                if (product.category === 'room'){
                    const name = product.name
                    const no = Number(name.length) - 1
                    const index = name.split('')[no]
                    rms[index] = {price: Number(product.salesPrice)}
                    if (product.shortRestPrice){
                        rms['SHORT REST'] = {price: Number(product.shortRestPrice)}
                    }
                }
            })
            setRooms(rms)
        }
    },[products])

    // useEffect(() => {

    //     const today =
    //         new Date(Date.now())
    //             .toISOString()
    //             .slice(0, 10)

    //     const board = {}

    //     const roomProducts = products.filter(
    //         (p) => p.category === 'room'
    //     )

    //     roomProducts.forEach((room) => {

    //         board[room.name] = {
    //             roomNo: room.name,
    //             status: 'Available',
    //             customerId: '',
    //             arrivalDate: '',
    //             departureDate: '',
    //             amount: Number(room.salesPrice || 0)
    //         }

    //     })

    //     accommodations.forEach((acc) => {

    //         const roomName = acc.roomNo

    //         if (!board[roomName]) return

    //         const arrival =
    //             new Date(acc.arrivalDate)
    //                 .getTime()

    //         const departure =
    //             new Date(acc.departureDate)
    //                 .getTime()

    //         const now =
    //             new Date(today)
    //                 .getTime()

    //         if (
    //             now >= arrival &&
    //             now <= departure
    //         ) {
    //             board[roomName].status = 'Occupied'
    //             board[roomName].customerId =
    //                 acc.customerId

    //             board[roomName].arrivalDate =
    //                 acc.arrivalDate

    //             board[roomName].departureDate =
    //                 acc.departureDate
    //         }

    //         else if (
    //             arrival > now
    //         ) {
    //             board[roomName].status =
    //                 'Reserved'
    //         }

    //     })

    //     const rooms =
    //         Object.values(board)

    //     const occupied =
    //         rooms.filter(
    //             r => r.status === 'Occupied'
    //         ).length

    //     const reserved =
    //         rooms.filter(
    //             r => r.status === 'Reserved'
    //         ).length

    //     const available =
    //         rooms.filter(
    //             r => r.status === 'Available'
    //         ).length

    //     const expectedCheckIns =
    //         accommodations.filter(acc =>
    //             acc.arrivalDate === today
    //         ).length

    //     const expectedCheckOuts =
    //         accommodations.filter(acc =>
    //             acc.departureDate === today
    //         ).length

    //     setOccupancyStats({
    //         totalRooms: rooms.length,
    //         occupiedRooms: occupied,
    //         availableRooms: available,
    //         reservedRooms: reserved,
    //         dirtyRooms: 0,
    //         occupancyRate:
    //             rooms.length
    //                 ? Number(
    //                     (
    //                         occupied /
    //                         rooms.length
    //                     ) * 100
    //                 ).toFixed(1)
    //                 : 0,
    //         expectedCheckIns,
    //         expectedCheckOuts
    //     })

    //     setRoomBoard(board)

    // }, [products, accommodations])


    useEffect(() => {
        // Only payment methods assigned to Accommodation Sales in Settings
        // show up here.
        const payPoints = paymentMethods.filter((method) => !Array.isArray(method.modules) || method.modules.includes('accommodationSales')).reduce((obj, method) => {
            if (method.name !== 'cash') {
                obj[method.name] = `${method.i_d}-${method.account}`
            } else {
                obj[method.name] = `${method.i_d}`
            }
            return obj
        }, {})
        setPayPoints({ ...payPoints, 'Employee': 'EMPLOYEE' })
    }, [paymentMethods])
    
    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(() => {
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        getApprovals(cmp_val, companyRecord)
        // getEmployees(cmp_val, companyRecord)
        getCustomers(cmp_val, companyRecord)
        getAccommodations(cmp_val, companyRecord)
        const intervalId = setInterval(() => {
            if (cmp_val) {
                getApprovals(cmp_val, companyRecord)
                getEmployees(cmp_val, companyRecord)
                getCustomers(cmp_val, companyRecord)
                getAccommodations(cmp_val, companyRecord)
            }
        }, intervalPeriod)
        return () => clearInterval(intervalId);
        // Starts its refresh loop when the workspace changes. The record and helpers
        // it reads are taken as they are then; listing them would restart the loop
        // and reload everything on every profile refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, intervalPeriod])

    // An approval the server posted the moment it was finally approved
    // (Settings > Approval Rules) shows up on its booking straight away.
    useEffect(() => {
        const refresh = (event) => { if (event.detail?.module === 'accommodation' && company) getAccommodations(company, companyRecord) }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // getAccommodations is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord])

    useEffect(() => {
        setAccommodationApprovals(approvals.filter((appr) => {
            return (
                appr.module === 'accommodation'
                && appr.section.toUpperCase() === 'postAccommodation'.toUpperCase()
            )
        }))

    }, [approvals])

    useEffect(() => {
        const isMine = (appr) => (
            companyRecord?.status === 'admin'
            || companyRecord?.access === 'admin'
            || companyRecord?.permissions?.includes('all')
            || appr.handlerId === companyRecord?.emailid
        )
        setAccommodationPending((approvals || []).filter((appr) => (
            appr.module === 'accommodation' && appr.section?.toUpperCase() === 'postAccommodation'.toUpperCase()
            && !appr.approved && !appr.message
        )))
        setAccommodationApproved((approvals || []).filter((appr) => (
            appr.module === 'accommodation' && appr.section?.toUpperCase() === 'postAccommodation'.toUpperCase()
            && appr.approved && isMine(appr)
        )))
    }, [approvals, companyRecord?.emailid, companyRecord?.status, companyRecord?.access, companyRecord?.permissions])

    useEffect(() => {
        if (curAccommodation?.paymentStatus === 'Make Payment') {
            setSelectedUnPaidAccommodations([])
            setCurSelectedUnPaidAccommodation('')
            setCurPaymentAmount(0)
        }
        if (curAccommodation) {
            setPostingDate(curAccommodation.postingDate)
            setAccommodationFields({ ...curAccommodation })
            setIsView(true)
        }
        else {
            setPostingDate(new Date(Date.now()).toISOString().slice(0, 10))
        }
        if (curApproval) {
            setImageUpload(null)
            setPostingDate(curAccommodation.postingDate)
            setAccommodationFields({ ...curAccommodation, ...curApproval.data })
            setIsView(true)
        }
    }, [curAccommodation, curApproval])

    useEffect(() => {
        if (isView || curApproval || curAccommodation || curCustomer) {
            setMobileDetailOpen(true)
        }
    }, [isView, curApproval, curAccommodation, curCustomer])

    const handleSyncOfflineAccommodation = async () => {
        if (!company || !companyRecord?.emailid) return;
        setIsSyncing(true);
        setAlertState('info');
        setAlert('Syncing offline Accommodation changes...');
        setAlertTimeout(10000);
        try {
            const results = await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
            const cmp_val = window.localStorage.getItem('sessn-cmp');
            if (cmp_val) {
                await Promise.all([
                    getApprovals(cmp_val, companyRecord),
                    getEmployees(cmp_val, companyRecord),
                    getCustomers(cmp_val, companyRecord),
                    getAccommodations(cmp_val),
                ])
            };
            if (Array.isArray(results)) {
                const failed = results.filter(r => r.status === 'error');
                if (failed.length) {
                    setAlertState('error');
                    setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                    setAlertTimeout(5000);
                } else {
                    setAlertState('success');
                    setAlert('Offline Accommodation Sync complete');
                    setAlertTimeout(1000);
                }
            } else {
                setAlertState('success');
                setAlert('Offline Accommodation Sync complete');
                setAlertTimeout(1000);
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Offline Accommodation Sync failed. Please try again.');
            setAlertTimeout(3000);
        } finally {
            setIsSyncing(false);
        }
    }

    useEffect(() => {
        const pendings = accommodations.filter((accommodation) => { return accommodation.paymentStatus === 'Make Payment' && accommodation.createdAt !== (curAccommodation ? curAccommodation.createdAt : 0) })
        setUnPaidAccommodations(pendings)
    }, [accommodations, curAccommodation])
    useEffect(() => {
        if (!isView) {
            setCustomerFields((customerFields) => {
                return { ...customerFields, i_d: 'CO-' + Number(customers.length + 1) }
            })
        }
    }, [customers, isView])
    useEffect(() => {
        const isNonAdmin = companyRecord?.status !== 'admin' && !allowBacklogs
        const today = currentDayWindow(getSessionStart).end
        const dayStart = currentDayWindow(getSessionStart).start
        if (isNonAdmin) {
            setSaleFrom(dayStart)
            setSaleTo(today)
        } else {
            // keep existing defaults for admins / allowBacklogs users
            if (!saleFrom) setSaleFrom(new Date(new Date().getFullYear(), new Date().getMonth(), 2).toISOString().slice(0, 10))
            if (!saleTo) setSaleTo(today)
        }
        if (companyRecord?.permissions.includes('approve_postaccommodation') || companyRecord?.status === 'admin') {
            setIsApprover(true)
        }
        // Sets the default date range when the user or backlog access changes.
        // Listing the dates would reset a non-admin's range each time it is set.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyRecord, allowBacklogs])
    useEffect(() => {
        if (accommodationCustomer) {
            calculateAccommodationSales()
        } else {
            setReportSales(null)
        }
        // calculateAccommodationSales is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accommodationCustomer])

    useEffect(() => {
        if (reportSales) {
            handleAccommodationViewClick(reportSales)
        }
        // handleAccommodationViewClick is remade on every render, so listing it
        // would rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reportSales])

    useEffect(() => {
        if (salesOpts) {
            setIsView(false)
            setCurApproval(null)
            setCurAccomodation(null)
            setImageUpload(null)
            setAccommodationFields({ ...defaultAccommodationFields })
            setCurCustomer(null)
            setCustomerFields({ ...defaultCustomerFields })
            setCustomerFields((customerFields) => {
                return { ...customerFields, i_d: 'CO-' + Number(customers.length + 1) }
            })
            setFillMode('')
        }
        // Resets the form when the listed value changes. Listing the values it reads
        // for defaults would wipe what the user is typing whenever they change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [salesOpts, setCurApproval])

    const calculateAccommodationSales = () => {
        var salesReportList = []
        
            customers.forEach((customer) => {
                if (!accommodationCustomer) {
                    const salesDoc = {}
                    salesDoc.customerId = customer.i_d
                    salesDoc.phoneNo = customer.phoneNo
                    var totalAccommodationAmount = 0
                    var totalPaymentAmount = 0
                    var totalAccommodationDays = 0
                    const roomDays = {}
                    accommodations.filter((ftrsale) => {
                        const slPostingDate = new Date(ftrsale.postingDate).getTime()
                        const fromDate = new Date(saleFrom).getTime()
                        const toDate = new Date(saleTo).getTime()
                        if (slPostingDate >= fromDate && slPostingDate <= toDate
                        ) {
                            return ftrsale
                        }
                        return false
                    }).forEach((accommodation, index) => {
                        if (accommodation.customerId === customer.i_d) {
                            var accommodationDays = 1
                            const arrivalDate = new Date(accommodation.arrivalDate).getTime()
                            const departureDate = new Date(accommodation.departureDate).getTime()
                            const days = (departureDate - arrivalDate) / (24 * 60 * 60 * 1000)
                            accommodationDays = days ? days : accommodationDays
                            roomDays[accommodation.roomNo] = Number(roomDays[accommodation.roomNo] || 0) + accommodationDays
                            totalAccommodationAmount += Number(accommodation.accommodationAmount)
                            totalPaymentAmount += Number(accommodation.paymentAmount)
                            totalAccommodationDays += accommodationDays
                        }
                    })
                    if (totalAccommodationDays) {
                        salesDoc.totalAccommodationAmount = totalAccommodationAmount
                        salesDoc.totalPaymentAmount = totalPaymentAmount
                        salesDoc.roomDays = roomDays
                        salesDoc.totalAccommodationDays = totalAccommodationDays
                        salesReportList = salesReportList.concat(salesDoc)
                    }
                } else {
                    accommodations.filter((ftrsale) => {
                        const slPostingDate = new Date(ftrsale.postingDate).getTime()
                        const fromDate = new Date(saleFrom).getTime()
                        const toDate = new Date(saleTo).getTime()
                        if (slPostingDate >= fromDate && slPostingDate <= toDate
                        ) {
                            return ftrsale
                        }
                        return false
                    }).forEach((accommodation) => {
                        if (accommodation.customerId === customer.i_d && customer.i_d === accommodationCustomer) {
                            const { employeeId, arrivalDate, departureDate, paymentReceipt,
                                accommodationAmount, postingDate, roomNo, paymentAmount, payPoint
                            } = accommodation
                            var accommodationDays = 1
                            const days = (new Date(departureDate).getTime() - new Date(arrivalDate).getTime()) / (24 * 60 * 60 * 1000)
                            accommodationDays = days ? days : accommodationDays
                            const cusSaleDoc = {}
                            cusSaleDoc.postingDate = postingDate
                            cusSaleDoc.roomNo = roomNo
                            cusSaleDoc.accommodationDays = accommodationDays
                            cusSaleDoc.accommodationAmount = accommodationAmount
                            cusSaleDoc.paymentAmount = paymentAmount
                            cusSaleDoc.payPoint = payPoint
                            cusSaleDoc.paymentReceipt = paymentReceipt
                            cusSaleDoc.employeeId = employeeId
                            salesReportList = salesReportList.concat(cusSaleDoc)
                        }
                    })
                }

            })
        
        setReportSales([...salesReportList])
    }
    const postAccommodation = async () => {
        setAccommodationStatus('Posting Accommodation...')
        const newAccommodation = {
            ...accommodationFields,
            postingDate: postingDate,
        }

        // Booking + GL charge posting (Dr Receivable, Cr Revenue) now happen
        // together, server-side, in one atomic request, previously this was
        // a bare createDoc insert with no documentNo/idempotency protection
        // and no ledger entry at all.
        const resps = await postWithResumability({
            accommodation: newAccommodation,
        }, "accommodations/postAccommodationCharge", server)
        setPostingOperationId(resps.operationId || null)

        if (resps.err || !resps.ok) {
            console.log(resps.mess)
            setAlertState('info')
            setAlert(resps.mess)
            setAlertTimeout(5000)
            setAccommodationStatus('Post Accommodation')
            accommodationFields.posted = false
            return
        }

        const createdAccommodation = resps.record
        const newAccommodations = [createdAccommodation, ...accommodations]
        setAccommodations(newAccommodations)
        setCurAccomodation(createdAccommodation)
        setIsView(true)
        setAccommodationFields({ ...createdAccommodation })
        getAccommodations(company)

        // If the booking form already captured an initial payment, record it
        // as a real payment right away (still one atomic, server-side call,
        // rather than the two amounts/statuses being computed in this file).
        const initialPaymentEvent = buildPaymentHistoryEntry(newAccommodation)
        if (initialPaymentEvent && Number(initialPaymentEvent.paymentAmount) > 0) {
            const paymentResp = await postWithResumability({
                payment: {
                    accommodationId: createdAccommodation._id,
                    paymentAmount: initialPaymentEvent.paymentAmount,
                    paymentDate: initialPaymentEvent.paymentDate,
                    payPoint: initialPaymentEvent.payPoint,
                    paymentReceipt: initialPaymentEvent.paymentReceipt,
                    imgId: initialPaymentEvent.imgId,
                    viewLink: initialPaymentEvent.viewLink,
                    downloadLink: initialPaymentEvent.downloadLink,
                },
            }, "accommodations/postAccommodationPayment", server)
            setPostingOperationId(paymentResp.operationId || null)
            if (!paymentResp.err && paymentResp.ok) {
                setCurAccomodation(paymentResp.record)
                setAccommodationFields({ ...paymentResp.record })
            }
        }

        setAlertState('success')
        setAlert('Accommodation Posted Successfully!')
        setAlertTimeout(1000)
        setAccommodationStatus('Post Accommodation')
        setFillMode('payment')
    }

    const postPayment = async (accommodationFields) => {
        setAlertState('info')
        setAlert(
            `Posting Payment...`
        )
        setAlertTimeout(100000)

        // Payment amount/status/history are now computed server-side from
        // the stored booking (in accommodations/postAccommodationPayment),
        // and the GL settlement posts atomically in the same request.
        // Previously this whole function computed paymentStatus in the
        // browser and sent it as a raw field update with no ledger entry.
        const primaryLeg = {
            accommodationId: curAccommodation?._id,
            createdAt: accommodationFields.createdAt,
            paymentAmount: accommodationFields.paymentAmount,
            paymentDate: postingDate || accommodationFields.postingDate,
            payPoint: accommodationFields.payPoint,
            paymentReceipt: accommodationFields.paymentReceipt,
            imgId: accommodationFields.imgId,
            viewLink: accommodationFields.viewLink,
            downloadLink: accommodationFields.downloadLink,
        }
        const cashSplit = Number(splitCashAmount) || 0
        // Split-bill: an additional cash leg paid alongside the main
        // payPoint above, in the same submission, cash needs no receipt
        // number/image (consistent with every other cash entry point in
        // this form). Sending `payments` (array) instead of the legacy
        // `payment` (single object) only when there's actually a split
        // keeps every other caller of this route (single-payment bookings,
        // the "apply receipt to other pending accommodations" bulk flow)
        // on the exact request shape it already sends.
        const resps = await postWithResumability(
            cashSplit > 0
                ? {
                    payments: [
                        primaryLeg,
                        {
                            accommodationId: curAccommodation?._id,
                            createdAt: accommodationFields.createdAt,
                            paymentAmount: cashSplit,
                            paymentDate: postingDate || accommodationFields.postingDate,
                            payPoint: 'cash',
                            paymentReceipt: 'cash',
                        },
                    ],
                }
                : { payment: primaryLeg },
            "accommodations/postAccommodationPayment", server)
        setPostingOperationId(resps.operationId || null)

        if (resps.err || !resps.ok) {
            console.log(resps.mess)
            setAlertState('error')
            setAlert(
                resps.mess
            )
            setAlertTimeout(5000)
        } else {
            removeApproval(company, 'accommodation', 'postaccommodation', {
                createdAt: accommodationFields.createdAt,
                postingDate: accommodationFields.postingDate
            })
            getAccommodations(company)
            setCurAccomodation(resps.record)
            setAccommodationFields({ ...accommodationFields, ...resps.record })
            setSplitCashAmount('')
            setIsView(true)
            setAlertState('success')
            setAlert(
                'Payment Updated Successfully!'
            )
            setAlertTimeout(1000)
        }
    }

    const handleImageSelect = async (e) => {
        const file = e.target.files[0]
        let blob = file;
        // ✅ Convert HEIC to JPEG if necessary
        if (file.type === "image/heic" || file.name.endsWith(".heic")) {
            try {
                const converted = await heic2any({
                    blob: file,
                    toType: "image/jpeg",
                    quality: 0.9,
                });
                blob = converted;
            } catch (err) {
                setAlertState('error')
                setAlert(`Image conversion failed: ${err}`)
                setAlertTimeout(3000)
                return
            }
        }

        setImageUpload(blob)
    }

    const handleImageUpload = async (imageUpload) => {
        if (!imageUpload) {
            setAlertState('error')
            setAlert("Please select an image first")
            setAlertTimeout(3000);
            return
        }
        setUploadingReceipt(true)
        setAlertState('info')
        setAlert('Uploading Receipt...')
        setAlertTimeout(100000)
        const collection = 'Accommodations'
        const createdAt = curAccommodation.createdAt
        const res = await uploadFile(
            imageUpload, company + "/Payment Receipts",
            createdAt, company, collection, server
        );
        if (res.mess) {
            setUploadingReceipt(false)
            setAlertState('error')
            setAlert(res.mess)
            setAlertTimeout(3000)
            return
        }
        if (res?.downloadLink) {
            setCurAccomodation((curAccommodation) => {
                return { ...curAccommodation, ...res }
            })
            setAccommodationFields((accommodationFields) => {
                return { ...accommodationFields, ...res, receiptLastUploadedBy: companyRecord?.emailid }
            })
            setUploadingReceipt(false)
            setAlertState('success')
            setAlert('Receipt Uploaded Successfully!')
            setAlertTimeout(1000)
            getAccommodations(company)
        }
    }

    const handleImageDelete = async (imgId) => {
        setDeletingReceipt(true)
        setAlertState('info')
        setAlert('Deleting Receipt...')
        setAlertTimeout(100000)
        const res = await deleteFile(imgId, server)
        if (res.success) {
            const updatedAccommodtion = {
                imgId: null,
                viewLink: null,
                downloadLink: null,
                receiptLastDeletedBy: companyRecord?.emailid
            }

            const resp = await fetchServer('POST', {
                database: company,
                collection: 'Accommodations',
                prop: [{ createdAt: curAccommodation.createdAt }, { ...updatedAccommodtion }]
            }, 'updateOneDoc', server)
            if (resp.updated) {
                setCurAccomodation((curAccommodation) => {

                    return { ...curAccommodation, ...updatedAccommodtion }
                })
                setAccommodationFields((accommodationFields) => {
                    return { ...accommodationFields, ...updatedAccommodtion }
                })
                setDeletingReceipt(false)
                setAlertState('success')
                setAlert('Receipt Deleted Successfully!')
                setAlertTimeout(1000)
                getAccommodations(company)
            }
        } else {
            setDeletingReceipt(false)
            setAlertState('error')
            setAlert('Error Deleting Receipt. Check your network!')
            setAlertTimeout(3000)
        }
    }

    const handleCustomerViewClick = (customer) => {
        setCurCustomer(customer)
        setSalesOpts('customers')
        setIsView(true)
        setCustomerFields({ ...customer })
        setIsView(true)
    }

    const handleAccommodationViewClick = (accommodation) => {
        setCurAccomodation(accommodation)
        setSalesOpts('accommodation')
        setImageUpload(null)
        if (fillmode) {
            setFillMode('')
        }
        setIsView(true)
    }

    const deleteAccommodation = async (accommodation) => {
        const today = new Date()
        let postDate = new Date(accommodation.postingDate).toISOString().slice(0, 10)
        if (postDate < new Date(today.setDate(today.getDate() - 1)).toISOString().slice(0, 10) && !companyRecord?.access === 'admin') {
            setAlertState('error')
            setAlert('Cannot delete accommodation after more than 1 day')
            setAlertTimeout(3000)
            return
        }
        if (deleteCount === accommodation.createdAt) {
            setAlertState('info')
            setAlert('Deleting...')
            const resps = await postWithResumability({
                database: company,
                collection: "Accommodations",
                update: { createdAt: accommodation.createdAt }
            }, "removeDoc", server)
            setPostingOperationId(resps.operationId || null)
            if (resps.err) {
                console.log(resps.mess)
                setAlertState('info')
                setAlert(resps.mess)
                setAlertTimeout(5000)
            } else {
                if (curApproval) {
                    removeApproval(company, 'accommodation', 'postaccommodation', {
                        createdAt: curApproval.createdAt,
                        postingDate: curApproval.postingDate
                    })
                }
                setIsView(false)
                setCurApproval(null)
                setCurAccomodation(null)
                setAccommodationFields({ ...defaultAccommodationFields })
                setAlertState('success')
                setAlert('Accommodation Deleted Successfully!')
                setDeleteCount(0)
                setAlertTimeout(1000)
                getAccommodations(company)
            }
        } else {
            setDeleteCount(accommodation.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }

    const handleSalesOpts = (e) => {
        const name = e.target.getAttribute('name')
        if (name) {
            setSalesOpts1(name)
            setSalesOpts(name)
        }
    }
    const handleSalesOpts1 = (e) => {
        const name = e.target.getAttribute('name')
        if (name) {
            setSalesOpts1(name)
            setSalesOpts(name)
        }
    }

    const handleCustomerFieldChange = (e) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value

        if (name) {
            setCustomerFields((customerFields) => {
                return { ...customerFields, [name]: value }
            })
        }
    }

    const handleAccommodationFieldChange = (e) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value

        if (name) {
            if (name === 'roomNo') {
                if (value) {
                    if (accommodationFields.arrivalDate && accommodationFields.departureDate) {
                        const arrivalDate = new Date(accommodationFields.arrivalDate).getTime()
                        const departureDate = new Date(accommodationFields.departureDate).getTime()
                        var defaultDays = 1
                        const multiple = (departureDate - arrivalDate) / (24 * 60 * 60 * 1000)
                        defaultDays = multiple > 0 ? multiple : defaultDays
                        setAccommodationFields((accommodationFields) => {
                            return { ...accommodationFields, [name]: value, accommodationAmount: defaultDays * rooms[value]['price'] }
                        })

                    } else {
                        setAccommodationFields((accommodationFields) => {
                            return { ...accommodationFields, [name]: value, accommodationAmount: rooms[value]['price'] }
                        })
                    }
                } else {
                    setAccommodationFields((accommodationFields) => {
                        return { ...accommodationFields, [name]: value, accommodationAmount: '' }
                    })
                }
            } else if (name === 'departureDate') {
                if (accommodationFields.arrivalDate) {
                    const date = new Date(value)
                    const arrDate = new Date(accommodationFields.arrivalDate)
                    if (date >= arrDate) {
                        const roomNo = accommodationFields.roomNo
                        const arrivalDate = new Date(accommodationFields.arrivalDate).getTime()
                        const departureDate = new Date(value).getTime()
                        defaultDays = 1
                        const multiple = (departureDate - arrivalDate) / (24 * 60 * 60 * 1000)
                        defaultDays = multiple > 0 ? multiple : defaultDays
                        setAccommodationFields((accommodationFields) => {
                            return { ...accommodationFields, [name]: value, accommodationAmount: roomNo ? (defaultDays * rooms[roomNo]['price']) : '' }
                        })
                    } else {
                        setAlertState('error')
                        setAlert('Departure Date cannot be less than arrival date')
                        setAlertTimeout(5000)
                    }
                } else {
                    setAlertState('error')
                    setAlert('Arrival Date is required')
                    setAlertTimeout(5000)
                    // setAccommodationFields((accommodationFields)=>{
                    //     return {...accommodationFields, [name]:value}
                    // })
                }
            } else if (name === 'arrivalDate') {
                if (accommodationFields.arrivalDate) {
                    const date = new Date(value)
                    const today = new Date()
                    if (date <= today) {
                        const roomNo = accommodationFields.roomNo
                        const arrivalDate = new Date(value).getTime()
                        const departureDate = new Date(accommodationFields.departureDate).getTime()
                        defaultDays = 1
                        const multiple = (departureDate - arrivalDate) / (24 * 60 * 60 * 1000)
                        defaultDays = multiple > 0 ? multiple : defaultDays
                        setAccommodationFields((accommodationFields) => {
                            return { ...accommodationFields, [name]: value, accommodationAmount: roomNo ? (defaultDays * rooms[roomNo]['price']) : '' }
                        })
                    } else {
                        setAlertState('error')
                        setAlert('You cannot set the arrival date in the future!')
                        setAlertTimeout(5000)
                    }
                } else {
                    const date = new Date(value)
                    const today = new Date()
                    if (date <= today) {
                        setAccommodationFields((accommodationFields) => {
                            return { ...accommodationFields, [name]: value }
                        })
                    } else {
                        setAlertState('error')
                        setAlert('You cannot set the arrival date in the future!')
                        setAlertTimeout(5000)
                    }
                }
            } else if (name === 'payPoint') {
                if (value === 'cash') {
                    setAccommodationFields((accommodationFields) => {
                        return { ...accommodationFields, [name]: value, paymentReceipt: 'CASH' }
                    })
                } else {
                    setAccommodationFields((accommodationFields) => {
                        return { ...accommodationFields, [name]: value }
                    })
                }
            } else if (name === 'paymentAmount') {
                if (value <= Number(accommodationFields.accommodationAmount)) {
                    setAccommodationFields((accommodationFields) => {
                        return { ...accommodationFields, [name]: value }
                    })
                }
            } else {
                setAccommodationFields((accommodationFields) => {
                    return { ...accommodationFields, [name]: value }
                })
            }

        }
    }
    const addCustomers = async () => {
        setCustomerStatus('Adding Customers...')
        const newCustomer = {
            ...customerFields,
            createdAt: new Date().getTime(),
        }

        const newCustomers = [newCustomer, ...customers]
        const resps = await fetchServer("POST", {
            database: company,
            collection: "Customers",
            update: newCustomer
        }, "createDoc", server)

        if (resps.err) {
            console.log(resps.mess)
            setAlertState('info')
            setAlert(resps.mess)
            setAlertTimeout(5000)
            setCustomerStatus('Add Customer')
        } else {
            // The ID worked out here was already taken (another device added
            // a customer first); the server saved this one under the next
            // free ID, which is the one shown from now on.
            if (resps.assigned?.i_d) newCustomer.i_d = resps.assigned.i_d
            setCustomers(newCustomers)
            setCurCustomer(newCustomer)
            setIsView(true)
            setCustomerFields({ ...newCustomer })
            getCustomers(company)
            setAlertState('success')
            setAlert(resps.assigned?.i_d ? `Customer added as ${resps.assigned.i_d}.` : 'Customer Added Successfully!')
            setAlertTimeout(resps.assigned?.i_d ? 4000 : 1000)
            setCustomerStatus('Add Customer')
        }
    }
    const deleteCustomer = async (customer) => {
        if (deleteCount === customer.createdAt) {
            var act = 0
            accommodations.forEach((accommodation) => {
                if (accommodation.customerId === customer.i_d) {
                    act++
                }
                if (act) {
                    return
                }
            })
            if (act) {
                setActionMessage('')
                setAlertState('error')
                setAlert(
                    `The Customer Record is in use in another Model. Delete the Corresponding Record Before Proceeding`
                )
                setAlertTimeout(12000)
            } else {
                setAlertState('info')
                setAlert('Deleting...')
                const resps = await fetchServer("POST", {
                    database: company,
                    collection: "Customers",
                    update: { createdAt: customer.createdAt }
                }, "removeDoc", server)
                if (resps.err) {
                    console.log(resps.mess)
                    setAlertState('info')
                    setAlert(resps.mess)
                    setAlertTimeout(5000)
                } else {
                    setIsView(false)
                    setCurCustomer(null)
                    setCustomerFields({ ...defaultCustomerFields })
                    setAlertState('success')
                    setAlert('Customer Deleted Successfully!')
                    setDeleteCount(0)
                    setAlertTimeout(1000)
                    getCustomers(company)
                }
            }
        } else {
            setDeleteCount(customer.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }
    return (
        <>
            <div className={`sales accommodation-page${mobileDetailOpen ? ' mobile-detail-open' : ''}`}>
                {/* Receipts Modal Trigger State  */}
                <PaymentReceiptsModal open={showReceiptsModal} onClose={() => setShowReceiptsModal(false)} paymentReceipts={paymentReceipts} />
                {showApprovalBox && <ApprovalBox
                    onClose={() => {
                        setShowApprovalBox(false)
                        setApprovalStatus(false)
                        setApprovalMessage('')
                    }}
                    module={'accommodation'}
                    section={'postaccommodation'}
                    postApprovalUpdate={() => {
                        postApprovalUpdate(company, 'accommodation', 'postaccommodation', curApproval)
                    }}
                />}
                {showReport && <AccommodationReport
                    rooms={rooms}
                    reportSales={reportSales}
                    multiple={!accommodationCustomer}
                    accommodationCustomer={accommodationCustomer}
                    setShowReport={(value) => {
                        setShowReport(value)
                        if (!accommodationCustomer) {
                            setReportSales(null)
                        }
                    }}
                    fromDate={saleFrom}
                    toDate={saleTo}
                />}
                {showReceipt && <AccommodationReceipt
                    curAccommodation={curAccommodation}
                    setShowReceipt={(value) => {
                        setShowReceipt(value)
                    }}
                />}
                {actionMessage && <Notify
                    notifyMessage={alert}
                    notifyState={alertState}
                    timeout={alertTimeout}
                    actionMessage={actionMessage}
                    action={() => {
                        // setActionMessage('Calculating...')
                        // acceptSalesDebt()
                    }}
                />}
                <div className='emplist saleslist'>
                    <div className='accommodation-sidebar-intro'>
                        <button
                            type='button'
                            className='mobile-detail-trigger'
                            onClick={() => {
                                setMobileDetailOpen(true)
                            }}
                        >
                            Open Workspace
                        </button>
                        <div className='accommodation-kicker'>Hospitality Desk</div>
                        <h2 className='accommodation-title'>Accommodation</h2>
                        <p className='accommodation-copy'>
                            Manage room postings, customer records, approvals, and payment follow-up from a friendlier hospitality workspace.
                        </p>
                        <div className='accommodation-stat-row'>
                            <div className='accommodation-stat-card'>
                                <span>Accommodation Records</span>
                                <strong>{accommodations.length}</strong>
                            </div>
                            <div className='accommodation-stat-card'>
                                <span>Customers</span>
                                <strong>{customers.length}</strong>
                            </div>
                            {accommodationPending.length > 0 && <div className='accommodation-stat-card'>
                                <span>Pending Approvals</span>
                                <strong>{accommodationPending.length}</strong>
                            </div>}
                            {accommodationApproved.length > 0 && <div className='accommodation-stat-card'>
                                <span>Approved (awaiting posting)</span>
                                <strong style={{ color: '#1d6b2f' }}>{accommodationApproved.length}</strong>
                            </div>}
                        </div>
                        <ApprovalDatesPanel sections={[
                            { label: 'Accommodation', pending: accommodationPending, approved: accommodationApproved },
                        ]} />
                    </div>
                    {companyRecord.status === 'admin' && <FaTableCells
                        className='allslrepicon'
                        onClick={() => {
                            calculateAccommodationSales()
                            if (saleTo && saleFrom) {
                                setShowReport(true)
                            }
                        }}
                    />}
                    <div className='accommodation-left-filter-bar'>
                        <div className='accommodation-left-filter-card'>
                            <div className='accommodation-left-filter-label'>Date From</div>
                                    <input
                                        className='accommodation-left-date-input'
                                        name='salesfrom'
                                        type='date'
                                        placeholder='From'
                                        value={saleFrom}
                                        disabled={!(companyRecord?.status === 'admin' || allowBacklogs)}
                                        min={(companyRecord?.status !== 'admin' && !allowBacklogs) ? currentDayWindow(getSessionStart).start : undefined}
                                        max={(companyRecord?.status !== 'admin' && !allowBacklogs) ? currentDayWindow(getSessionStart).end : undefined}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                                const dayStart = currentDayWindow(getSessionStart).start
                                                const today = currentDayWindow(getSessionStart).end
                                                if (new Date(val).getTime() < new Date(dayStart).getTime()) {
                                                    setSaleFrom(dayStart)
                                                } else if (new Date(val).getTime() > new Date(today).getTime()) {
                                                    setSaleFrom(today)
                                                } else {
                                                    setSaleFrom(val)
                                                }
                                            } else {
                                                setSaleFrom(val)
                                            }
                                            setAccommodationCustomer('')
                                        }}
                                    />
                        </div>
                        <div className='accommodation-left-filter-card'>
                            <div className='accommodation-left-filter-label'>Date To</div>
                            <input
                                className='accommodation-left-date-input'
                                name='salesto'
                                type='date'
                                placeholder='To'
                                value={saleTo}
                                disabled={!(companyRecord?.status === 'admin' || allowBacklogs)}
                                min={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).start : undefined}
                                max={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).end : undefined}
                                onChange={(e) => {
                                    const val = e.target.value
                                    if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                        const dayStart = currentDayWindow(getSessionStart).start
                                        const today = currentDayWindow(getSessionStart).end
                                        if (new Date(val).getTime() < new Date(dayStart).getTime()) {
                                            setSaleTo(dayStart)
                                        } else if (new Date(val).getTime() > new Date(today).getTime()) {
                                            setSaleTo(today)
                                        } else {
                                            setSaleTo(val)
                                        }
                                    } else {
                                        setSaleTo(val)
                                    }
                                    setAccommodationCustomer('')
                                }}
                            />
                        </div>
                    </div>
                    <div className='accommodation-left-action-row'>
                        <button className="accommodation-left-sync-btn" onClick={handleSyncOfflineAccommodation} disabled={isSyncing}>{isSyncing ? 'Syncing...' : 'Sync()'}</button>
                    </div>
                    <div className='accommodation-left-toggle-bar'
                        onClick={handleSalesOpts1}
                    >
                        <div name='customers' className={salesOpts1 === 'customers' ? 'accommodation-left-toggle-chip active' : 'accommodation-left-toggle-chip'}>Customers</div>
                        <div name='accommodation' className={salesOpts1 === 'accommodation' ? 'accommodation-left-toggle-chip active' : 'accommodation-left-toggle-chip'}>Accommodation</div>
                    </div>
                    {salesOpts1 === 'accommodation' && companyRecord.status === 'admin' && <div className='accommodation-left-select-wrap'>
                        <select
                            className='accommodation-left-select'
                            name='accommodationCustomer'
                            type='text'
                            value={accommodationCustomer}
                            onChange={(e) => {
                                setAccommodationCustomer(e.target.value)
                            }}
                        >
                            <option value=''>All Customers</option>
                            {customers?.map((customer) => {
                                return (
                                    <option
                                        key={customer.i_d}
                                        value={customer.i_d}
                                    >
                                        {`(${customer.i_d}) ${customer.fullName.toUpperCase()}`}
                                    </option>
                                )
                            })}
                        </select>
                    </div>}
                    {salesOpts1 === 'accommodation' && accommodations?.filter((ftrsale) => {
                        // allow linked approval records through regardless of date bounds
                        const hasApproval = accommodationApprovals.find((accappr) => accappr.link === ftrsale.createdAt)
                        if (hasApproval) return ftrsale

                        const slCreatedAt = new Date(ftrsale.postingDate).getTime()
                        const fromDate = new Date(saleFrom).getTime()
                        const toDate = new Date(saleTo).getTime()

                        if (slCreatedAt >= fromDate && slCreatedAt <= toDate) {
                            if (accommodationCustomer) {
                                if (accommodationCustomer === ftrsale.customerId) {
                                    return ftrsale
                                }
                            } else {
                                if (companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('view_all_accommodation')) {
                                    if (ftrsale.employeeId === companyRecord.emailid) {
                                        return ftrsale
                                    }
                                } else {
                                    return ftrsale
                                }
                            }
                        }
                        return false
                    }).map((accommodation, index) => {
                        const accommodationApproval = accommodationApprovals.find((accappr) => {
                            return accappr.link === accommodation.createdAt
                        })

                        if (accommodationApproval) {
                            accommodation.approval = accommodationApproval
                        }
                        const { createdAt, postingDate, employeeId, customerId, roomNo, accommodationAmount,
                            arrivalDate, departureDate, arrivalTime, departureTime, paymentStatus, paymentAmount,
                            approval
                        } = accommodation
                        var textColor = 'red'
                        if (approval?.approved) {
                            textColor = 'green'
                        }
                        return (
                            <div className={'dept relative' + (curAccommodation?.createdAt === createdAt ? ' curview' : '')} key={index}
                                ref={(el) => { if (el && createdAt) accommodationCardRefs.current[createdAt] = el; }}
                                onClick={(e) => {
                                    handleAccommodationViewClick(accommodation)
                                }}
                            >
                                <div
                                    className={'stsvw' + (paymentStatus === 'Fully Paid' ? ' stspd' : ' stsupd')}
                                    style={{
                                        border: approval ? `solid ${textColor} 3px` : 'solid black 0px'
                                    }}
                                    onClick={() => {
                                        setFillMode('payment')
                                        if (approval) {
                                            setCurApproval(approval)
                                            setAccommodationFields({ ...accommodationFields, ...approval.data })
                                        } else {
                                            setCurApproval(null)
                                        }
                                    }}
                                >
                                    <div>{approval ? (approval.approved ? paymentStatus : (isApprover ? 'Approve Payment' : paymentStatus)) : (paymentStatus)}</div>
                                </div>
                                <div className={'dets sldets'}>

                                    <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                    <div>Room No: <b>{roomNo}</b></div>
                                    <div>Rented By: {customers?.map((customer) => {
                                        if (customerId === customer.i_d) {
                                            return <b>{`${customer.fullName}`}</b>
                                        }
                                        return undefined

                                    })}</div>
                                    <div>Amount: <b>{'₦' + accommodationAmount.toLocaleString()}</b></div>
                                    <div>Payment Amount: <b>{'₦' + paymentAmount.toLocaleString()}</b></div>
                                    <div>Debt: <b>{'₦' + (Number(accommodationAmount) - Number(paymentAmount)).toLocaleString()}</b></div>
                                    <div>Arrival Date (Time): <b>{`${getDate(arrivalDate)} (${arrivalTime})`}</b></div>
                                    <div>Departure Date (Time): <b>{`${getDate(departureDate)} (${departureTime})`}</b></div>
                                    <div className='deptdesc'>{`Accommodation Posted By:`} <b>{
                                        employees.length ? employees.filter((employee) => {
                                            return employee.i_d === employeeId
                                        })[0]?.['firstName'] : ''
                                    }</b></div>
                                    {approval && approval?.approvers?.length > 0 &&
                                        <div
                                            className='deptdesc'
                                            style={{
                                                fontWeight: 'bold',
                                                fontSize: '13px',
                                                color: 'greenyellow',
                                                background: 'rgba(0,0,0,0.7)',
                                                width: 'fit-content',
                                                padding: '5px',
                                                borderRadius: '8px',
                                                border: 'solid greenyellow 3px',
                                            }}
                                        >
                                            ## PAYMENT VERIFIED ##
                                        </div>
                                    }
                                    {approval && (isApprover || companyRecord?.permissions.includes('view_all_accommodation')) && <div className='deptdesc' style={{ fontWeight: 'bold', fontSize: '12px' }}>Payment Point: {payPoints[approval.data.payPoint].toUpperCase()}</div>}
                                    {approval && (isApprover || companyRecord?.permissions.includes('view_all_accommodation')) && <div className='deptdesc' style={{ fontWeight: 'bold', fontSize: '12px' }}>Receipt No: {approval.data.paymentReceipt}</div>}
                                    {approval && isApprover && <div className='deptdesc' style={{ fontSize: '13px', color: 'red' }}>{
                                        approval.data?.voidReceipt &&
                                        <div onClick={() => { setShowReceiptsModal(true) }}><span style={{ fontWeight: 'bold' }}>Void Receipt Reason:</span> Receipt "{approval.data?.voidReceipt.voidReceipt}" already used on the date {approval.data?.voidReceipt.voidReceiptDate} for {payPoints[approval.data?.voidReceipt.voidReceiptPoint]}. <span>Click to Find Receipt Report</span></div>
                                    }</div>}
                                </div>
                                {(companyRecord.status === 'admin') && <div
                                    className='edit'
                                    style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                    name='delete'
                                    onClick={() => {
                                        setAlertState('info')
                                        setAlert('You are about to delete the selected Accommodation Record. Please Delete again if you are sure!')
                                        setAlertTimeout(5000)
                                        deleteAccommodation(accommodation)
                                    }}
                                >
                                    Delete
                                </div>}
                            </div>
                        )
                    })}
                    {salesOpts1 === 'customers' && customers?.map((customer, index) => {
                        const { i_d, fullName, email, phoneNo, createdAt } = customer
                        return (
                            <div className={'dept' + (curCustomer?.createdAt === createdAt ? ' curview' : '')} key={index}
                                onClick={(e) => {
                                    handleCustomerViewClick(customer)
                                }}
                            >
                                <div className='dets sldets'>
                                    <div>Customer ID: <b>{i_d}</b></div>
                                    <div>Full Name: <b>{fullName}</b></div>
                                    <div>Phone No: <b>{phoneNo}</b></div>
                                    {email && <div>Email: <b>{email}</b></div>}
                                </div>
                                {(companyRecord.status === 'admin') && <div
                                    className='edit'
                                    name='delete'
                                    style={{ color: 'red' }}
                                    onClick={() => {
                                        setAlertState('info')
                                        setAlert('You are about to delete the selected Customer Record. Please Delete again if you are sure!')
                                        setAlertTimeout(5000)
                                        deleteCustomer(customer)
                                    }}
                                >
                                    Delete
                                </div>}
                            </div>
                        )
                    })}
                </div>
                <div className='empview salesview'>
                    <div className='accommodation-detail-intro'>
                        <button
                            type='button'
                            className='detail-mobile-back'
                            onClick={() => {
                                setMobileDetailOpen(false)
                            }}
                        >
                            <MdArrowBack />
                            Back to list
                        </button>
                        <div className='accommodation-kicker'>Hospitality Workspace</div>
                        <h2 className='accommodation-detail-title'>
                            {salesOpts === 'customers' ? 'Customer Records' : 'Accommodation Posting'}
                        </h2>
                        <p className='accommodation-copy'>
                            {salesOpts === 'customers'
                                ? 'Create and inspect customer profiles in the refreshed hospitality records panel.'
                                : 'Handle room postings and payment approval steps without changing the current business rules.'}
                        </p>
                        {salesOpts === 'accommodation' && curAccommodation && <div className='accommodation-active-meta'>
                            <span>{getDate(curAccommodation.postingDate)}</span>
                            <span>{curAccommodation.roomNo || 'Room'}</span>
                            <span>{'N' + Number(curAccommodation.accommodationAmount || 0).toLocaleString()}</span>
                            <span>{curAccommodation.paymentStatus || 'Pending'}</span>
                        </div>}
                        {salesOpts === 'customers' && curCustomer && <div className='accommodation-active-meta'>
                            <span>{curCustomer.fullName}</span>
                            <span>{curCustomer.phoneNo || 'No phone'}</span>
                            <span>{curCustomer.email || 'No email'}</span>
                        </div>}
                        {isView && salesOpts === 'accommodation' &&
                            <FaReceipt
                                className='slrepicon'
                                title="Accommodation Receipt"
                                onClick={() => {
                                    setShowReceipt(true)
                                }}
                            />
                        }
                    </div>
                    {['accommodation', 'customers'].includes(salesOpts) &&
                        <MdAdd
                            className='slsadd'
                            onClick={() => {
                                if (salesOpts === 'accommodation') {
                                    setFillMode('')
                                    setIsView(false)
                                    setAccommodationFields({ ...defaultAccommodationFields })
                                    setCurAccomodation(null)
                                } else if (salesOpts === 'customers') {
                                    setIsView(false)
                                    setCustomerFields({ ...defaultCustomerFields })
                                    setCurCustomer(null)
                                }
                                setCurApproval(null)
                                setIsApprover(false)
                                setSelectedUnPaidAccommodations([])
                                setCurSelectedUnPaidAccommodation('')
                                setCurPaymentAmount('')
                                setImageUpload(null)
                            }}
                        />
                    }

                    <div className='salesfm'>
                        <div className='formtitle padtitle'>
                            <div className={'frmttle'}>
                                {`HOSPITALITY RECORDS`}
                            </div>
                        </div>
                        {<div className='salesopts' onClick={handleSalesOpts}>
                            <div name='customers' className={salesOpts === 'customers' ? 'slopts' : ''}>Customers</div>
                            <div name='accommodation' className={salesOpts === 'accommodation' ? 'slopts' : ''}>Accommodation</div>
                        </div>}
                        {/* {salesOpts === 'accommodation' && <div className='hc-booking-type'>

                            <label>

                                Booking Type

                            </label>

                            <select
                                value={bookingType}
                                onChange={(e)=>

                                    setBookingType(
                                        e.target.value
                                    )

                                }
                            >

                                <option value='individual'>
                                    Individual
                                </option>

                                <option value='family'>
                                    Family
                                </option>

                                <option value='corporate'>
                                    Corporate
                                </option>

                                <option value='group'>
                                    Group
                                </option>

                            </select>

                        </div>}
                        {
                            bookingType !==
                            'individual' && salesOpts === 'accommodation' &

                            <input

                                className='hc-input'

                                placeholder='Group Name'

                                value={groupName}

                                onChange={(e)=>

                                    setGroupName(
                                        e.target.value
                                    )

                                }

                            />
                        } */}
                        {salesOpts === 'accommodation' && fillmode === '' && <div className='addnewsales'>
                            <div className='inpcov'>
                                <div>Employee ID</div>
                                <select
                                    className='forminp'
                                    name='employeeId'
                                    type='text'
                                    value={accommodationFields.employeeId}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Sales Person</option>
                                    {employees.filter((fltemp) => {
                                        if (fltemp.dismissalDate) {
                                            if (new Date(fltemp.dismissalDate).getMonth() >= new Date(saleFrom).getMonth()) {
                                                return fltemp
                                            }
                                        } else {
                                            return fltemp
                                        }
                                        return false

                                    }).map((employee) => {
                                        return (
                                            <option
                                                key={employee.i_d}
                                                value={employee.i_d}
                                            >
                                                {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                            </option>
                                        )
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <div>Select Customer</div>
                                <input
                                    className='forminp'
                                    name='customerId'
                                    type='text'
                                    list='customerslist'
                                    placeholder='Select Customer'
                                    value={accommodationFields.customerId}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                                <datalist id='customerslist'>
                                    <option value=''>Select Customer</option>
                                    {customers?.map((customer) => {
                                        return (
                                            <option
                                                key={customer.i_d}
                                                value={customer.i_d}
                                            >
                                                {`(${customer.i_d}) ${customer.fullName.toUpperCase()}`}
                                            </option>
                                        )
                                    })}
                                </datalist>
                            </div>
                            <div className='inpcov'>
                                <div>Room Number</div>
                                <select
                                    className='forminp'
                                    name='roomNo'
                                    type='text'
                                    value={accommodationFields.roomNo}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Room No</option>
                                    {Object.keys(rooms).map((room) => {
                                        return <option key={room} value={room}>{`ROOM ${room}`}</option>
                                    })}
                                </select>
                            </div>
                            {/* <div className='hc-room-selector'>

                                {

                                    products

                                    .filter(
                                        p =>
                                        p.category === 'room'
                                    )

                                    .map(room => {

                                        const selected =
                                            selectedRooms.includes(
                                                room.name
                                            )

                                        return (

                                            <div

                                                key={room.name}

                                                className={`
                                                    hc-room-pill
                                                    ${
                                                        selected
                                                        ?
                                                        'active'
                                                        :
                                                        ''
                                                    }
                                                `}

                                                onClick={()=>

                                                    toggleRoomSelection(
                                                        room.name
                                                    )

                                                }

                                            >

                                                {room.name}

                                            </div>

                                        )

                                    })

                                }

                            </div> */}
                            <div className='inpcov'>
                                <div>Amount</div>
                                <input
                                    className='forminp'
                                    name='accommodationAmount'
                                    type='number'
                                    placeholder='Amount'
                                    value={accommodationFields.accommodationAmount}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Arrival Date</div>
                                <input
                                    className='forminp'
                                    name='arrivalDate'
                                    type='date'
                                    placeholder='Arrival Date'
                                    value={accommodationFields.arrivalDate}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Departure Date</div>
                                <input
                                    className='forminp'
                                    name='departureDate'
                                    type='date'
                                    placeholder='Departure Date'
                                    value={accommodationFields.departureDate}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Arrival Time</div>
                                <input
                                    className='forminp'
                                    name='arrivalTime'
                                    type='time'
                                    placeholder='Arrival Time'
                                    value={accommodationFields.arrivalTime}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Departure Time</div>
                                <input
                                    className='forminp'
                                    name='departureTime'
                                    type='time'
                                    placeholder='Departure Time'
                                    value={accommodationFields.departureTime}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                        </div>}
                        {salesOpts === 'accommodation' && fillmode === 'payment' && <div className='acpymdt'>{`Payment Details (Room No: ${accommodationFields.roomNo}, Date: ${accommodationFields.postingDate})`}</div>}
                        {salesOpts === 'accommodation' && fillmode === 'payment' && <div className='addnewsales'>
                            <div className='inpcov'>
                                <div>Payment Amount</div>
                                <input
                                    className='forminp'
                                    name='paymentAmount'
                                    type='number'
                                    placeholder='Payment Amount'
                                    value={accommodationFields.paymentAmount}
                                    disabled={isView && (['Partially Paid', 'Fully Paid'].includes(accommodationFields.paymentStatus) || curApproval?.approved)}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Select Payment Point</div>
                                <select
                                    className='forminp'
                                    name='payPoint'
                                    type='text'
                                    placeholder='Payment Point'
                                    value={accommodationFields.payPoint}
                                    disabled={(isView && (['Partially Paid', 'Fully Paid'].includes(accommodationFields.paymentStatus) || curApproval?.approved)) || selectedUnPaidAccommodations.length > 0}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Payment Point</option>

                                    {Object.keys(payPoints).map((payPoint, index) => {
                                        if (isView) {
                                            return <option key={index} value={payPoint}>{payPoints[payPoint]}</option>
                                        }
                                        else if (!['moniepoint1', 'moniepoint3'].includes(payPoint)) {
                                            return <option key={index} value={payPoint}>{payPoints[payPoint]}</option>
                                        }
                                        return undefined
                                    })}
                                </select>
                            </div>
                            {accommodationFields.payPoint && accommodationFields.payPoint !== 'cash' && <div className='inpcov'>
                                <div>Also Paid in Cash (optional split)</div>
                                <input
                                    className='forminp'
                                    name='splitCashAmount'
                                    type='number'
                                    placeholder='Cash portion of this payment, if any'
                                    value={splitCashAmount}
                                    disabled={isView && (['Partially Paid', 'Fully Paid'].includes(accommodationFields.paymentStatus) || curApproval?.approved)}
                                    onChange={(e) => setSplitCashAmount(e.target.value)}
                                />
                            </div>}
                            <div className='inpcov'>
                                <div>Payment Receipt</div>
                                <input
                                    className='forminp'
                                    name='paymentReceipt'
                                    type='text'
                                    placeholder='Enter Receipt Number'
                                    disabled={(isView && (['Partially Paid', 'Fully Paid'].includes(accommodationFields.paymentStatus) || curApproval?.approved)) || accommodationFields.payPoint === 'cash' || selectedUnPaidAccommodations.length > 0}
                                    value={accommodationFields.paymentReceipt}
                                    onChange={(e) => {
                                        handleAccommodationFieldChange(e)
                                    }}
                                />
                            </div>

                            {/* Logic for Payment Receipt Upload Here */}
                            {accommodationFields?.paymentReceipt?.toLowerCase() !== 'cash' && accommodationFields.payPoint && <section className='imgview'>

                                <div className='acpymdt'>Upload Payment Receipt</div>

                                {(accommodationFields.imgId || imageUpload) &&

                                    <a href={(accommodationFields?.imgId && fileSrc(accommodationFields.imgId)) || accommodationFields?.viewLink || ''} target="_blank" rel="noopener noreferrer">
                                        <img className='imgtag' src={(accommodationFields?.imgId ? fileSrc(accommodationFields.imgId) : '') || (imageUpload ? (URL.createObjectURL(imageUpload)) : '')}
                                            alt='receipt'
                                        />
                                    </a>
                                }
                                {!imageUpload && !accommodationFields.imgId && <div className='inpcov'>
                                    <div>Upload Image</div>
                                    <input
                                        className='forminp'
                                        name='imgId'
                                        type='file'
                                        accept='image/*'
                                        capture="environment"
                                        onChange={(e) => {
                                            handleImageSelect(e)
                                        }}
                                    />
                                </div>}
                                {(!accommodationFields.imgId) && <button
                                    className='imgupld'
                                    style={{ cursor: uploadingReceipt ? 'not-allowed' : 'pointer' }}
                                    disabled={uploadingReceipt}
                                    onClick={() => {
                                        handleImageUpload(imageUpload)
                                    }}
                                > Upload</button>}
                                {((((companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('edit_payment_receipts')) && accommodationFields.imgId) || imageUpload) && <button
                                    className='imgupld'
                                    color='red'
                                    style={{ cursor: deletingReceipt ? 'not-allowed' : 'pointer' }}
                                    disabled={deletingReceipt}
                                    onClick={() => {
                                        setImageUpload(null)
                                        if (accommodationFields.imgId) {
                                            handleImageDelete(accommodationFields.imgId)
                                        }
                                    }}
                                > Delete</button>)
                                }
                            </section>}

                            {accommodationFields.paymentStatus === 'Make Payment' && !curApproval && (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('allow_group_payment')) && <>
                                <div className='acpymdt'>Apply Receipt to other Pending Accommodations</div>
                                <div className='inpcov'>
                                    <div>Select Other Accommodation to Pay</div>
                                    <select
                                        className='forminp'
                                        name='multiplePayments'
                                        type='text'
                                        placeholder='Select A Pending Accommodation'
                                        value={curSelectedUnPaidAccommodation}
                                        onChange={(e) => {
                                            setCurSelectedUnPaidAccommodation(e.target.value)
                                        }}
                                    >
                                        <option value=''>Select A Pending Accommodation</option>
                                        {unPaidAccommodations.filter((flt) => {
                                            return !(selectedUnPaidAccommodations.map((sel) => { return sel.createdAt })).includes(flt.createdAt)
                                        }).map((accm, index1) => {
                                            return <option key={index1} value={accm.createdAt}>{`Rooom ${accm.roomNo} (${accm.postingDate} By ${accm.customerId})`}</option>
                                        })}
                                    </select>
                                </div>
                                <div className='inpcov'>
                                    <div>Payment Amount</div>
                                    <input
                                        className='forminp'
                                        name='paymentAmount'
                                        type='number'
                                        placeholder='Enter Payment Amount'
                                        disabled={!curSelectedUnPaidAccommodation}
                                        value={curPaymentAmount}
                                        onChange={(e) => {
                                            const relatedAccommodation = unPaidAccommodations.find((accm) => { return accm.createdAt === Number(curSelectedUnPaidAccommodation) })
                                            if (e.target.value <= Number(relatedAccommodation?.accommodationAmount || 0)) {
                                                setCurPaymentAmount(e.target.value)
                                            }
                                        }}
                                    />
                                </div>
                                <div className='acpymdt' style={{ marginTop: '0px' }}>
                                    <div
                                        className='yesbtn salesyesbtn'
                                        title='Fill All Fields plus the payPoint and PayReceipt first'
                                        style={{
                                            cursor: (
                                                curSelectedUnPaidAccommodation
                                                && curPaymentAmount
                                                && accommodationFields.payPoint
                                                && accommodationFields.paymentReceipt
                                            ) ? 'pointer' : 'not-allowed'
                                        }}
                                        onClick={() => {
                                            if (
                                                curSelectedUnPaidAccommodation
                                                && curPaymentAmount
                                                && accommodationFields.payPoint
                                                && accommodationFields.paymentReceipt
                                            ) {
                                                const selectedAcc = unPaidAccommodations.find((accm) => {
                                                    return accm.createdAt === Number(curSelectedUnPaidAccommodation)
                                                })
                                                if (selectedAcc) {
                                                    setSelectedUnPaidAccommodations((prevState) => {
                                                        return [
                                                            {
                                                                ...selectedAcc,
                                                                paymentAmount: curPaymentAmount,
                                                                paymentReceipt: accommodationFields.paymentReceipt,
                                                                payPoint: accommodationFields.payPoint,
                                                                imgId: accommodationFields.imgId,
                                                                viewLink: accommodationFields.viewLink,
                                                                downloadLink: accommodationFields.downloadLink
                                                            },
                                                            ...prevState
                                                        ]
                                                    })
                                                    setCurSelectedUnPaidAccommodation('')
                                                    setCurPaymentAmount('')
                                                }
                                            }
                                        }}
                                    >
                                        Add Payment (+)
                                    </div>
                                </div>
                                {selectedUnPaidAccommodations.length > 0 && selectedUnPaidAccommodations.map((accommodation, index) => {
                                    return (
                                        <div className='acpymdt' key={index} style={{ textAlign: 'left' }}>
                                            <div>{`Room No: ${accommodation.roomNo}`}</div>
                                            <div>{`Payment Point: ${accommodation.payPoint}`}</div>
                                            <div>{`Amount: ₦${Number(accommodation.paymentAmount).toLocaleString()}`}</div>
                                            <div>{`Receipt No: ${accommodation.paymentReceipt || 'N/A'}`}</div>
                                            <div>{`Debt: ₦${(Number(accommodation.accommodationAmount) - Number(accommodation.paymentAmount)).toLocaleString()}`}</div>
                                            <p>....</p>
                                            {(accommodation.createdAt !== curAccommodation.createdAt) && <div
                                                className='edit'
                                                style={{ color: 'red', cursor: 'pointer', marginTop: '3px' }}
                                                onClick={() => {
                                                    setSelectedUnPaidAccommodations((prevState) => {
                                                        return prevState.filter((accm, index1) => {
                                                            return accm.createdAt !== accommodation.createdAt
                                                        })
                                                    })
                                                }}
                                            >Remove</div>}
                                        </div>
                                    )
                                })}
                            </>}

                        </div>}

                        {salesOpts === 'customers' && <div className='basic'>
                            <div className='inpcov'>
                                <div>Customer ID</div>
                                <input
                                    className='forminp'
                                    name='i_d'
                                    type='text'
                                    placeholder='Customer ID'
                                    value={customerFields.i_d}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Customer Name</div>
                                <input
                                    className='forminp'
                                    name='fullName'
                                    type='text'
                                    placeholder='Customer Full Name'
                                    value={customerFields.fullName}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Address</div>
                                <input
                                    className='forminp'
                                    name='address'
                                    type='text'
                                    placeholder='Customer Address'
                                    value={customerFields.address}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Email Address</div>
                                <input
                                    className='forminp'
                                    name='email'
                                    type='text'
                                    placeholder='Email Address'
                                    value={customerFields.email}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Phone No</div>
                                <input
                                    className='forminp'
                                    name='phoneNo'
                                    type='text'
                                    placeholder='Customer Phone No'
                                    value={customerFields.phoneNo}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>State of Origin</div>
                                <input
                                    className='forminp'
                                    name='stateOfOrigin'
                                    type='text'
                                    placeholder='Stae of Origin'
                                    value={customerFields.stateOfOrigin}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Local Government Area</div>
                                <input
                                    className='forminp'
                                    name='localGovernmentArea'
                                    type='text'
                                    placeholder='Customer LGA'
                                    value={customerFields.localGovernmentArea}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleCustomerFieldChange(e)
                                    }}
                                />
                            </div>
                        </div>}
                    </div>
                    {(!isView || (curAccommodation?.paymentStatus !== 'Fully Paid' && fillmode === 'payment')) && <div className='confirm'>
                        {(salesOpts === 'accommodation' && !fillmode) && <div className='inpcov salesinpcov'>
                            <input
                                className='forminp'
                                name='postingDate'
                                type='date'
                                placeholder='Posting Date'
                                value={postingDate}
                                disabled={!companyRecord.status === 'admin'}
                                onChange={(e) => {
                                    const date = new Date(e.target.value)
                                    const today = new Date()
                                    if (date <= today) {
                                        setPostingDate(e.target.value)
                                    } else {
                                        setAlertState('error')
                                        setAlert('You cannot set the posting date in the future!')
                                        setAlertTimeout(5000)
                                    }
                                }}
                            />
                        </div>}

                        {(salesOpts === 'accommodation' && accommodationFields?.paymentStatus === 'Make Payment') && ((companyRecord?.status === 'admin' && !curApproval?.approved) || companyRecord?.permissions.includes('accommodations')) && <div className='yesbtn salesyesbtn'
                            style={{
                                cursor: (accommodationFields.accommodationAmount && !accommodationFields.posted) ? 'pointer' : 'not-allowed'
                            }}
                            onClick={() => {
                                if (accommodationFields.accommodationAmount) {
                                    if (accommodationFields.employeeId === companyRecord?.emailid || (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approve_postaccommodation'))) {
                                        if (fillmode === 'payment') {
                                            if (accommodationFields.paymentAmount > 0 && accommodationFields.payPoint &&
                                                accommodationFields.paymentReceipt
                                            ) {
                                                if (accommodationFields.imgId || accommodationFields.paymentReceipt.toLowerCase() === 'cash') {
                                                    const paymentFields = {
                                                        paymentAmount: accommodationFields.paymentAmount,
                                                        payPoint: accommodationFields.payPoint,
                                                        paymentReceipt: accommodationFields.paymentReceipt
                                                    }
                                                    let foundVoidReceipt = false
                                                    let voidReceiptDetails = {}
                                                    let usedReceipt = paymentReceipts.find((payrec) => {
                                                        const payRecs = String(payrec?.paymentReceipt).split(',').map((rec) => {
                                                            if (rec.trim('').toLowerCase() === 'cash') {
                                                                return rec.trim('')
                                                            } else {
                                                                return Number(rec.trim(''))
                                                            }
                                                        }).filter((fltRec) => {
                                                            return fltRec !== 'cash'
                                                        })
                                                        let accRecs = String(accommodationFields.paymentReceipt).split(',').filter((rec) => {
                                                            return rec.trim('').toLowerCase() !== 'cash'
                                                        })
                                                        let accRecFiltered = accRecs.filter((fltRec) => {
                                                            return (
                                                                (payrec.paymentReceipt === Number(fltRec)
                                                                    || payRecs.includes(Number(fltRec)))
                                                                && payrec.paymentPoint === accommodationFields.payPoint
                                                            )
                                                        })
                                                        return accRecFiltered.length > 0
                                                    })
                                                    if (usedReceipt) {
                                                        foundVoidReceipt = true
                                                        voidReceiptDetails = {
                                                            voidReceipt: usedReceipt?.paymentReceipt,
                                                            voidReceiptDate: usedReceipt?.paymentDate,
                                                            voidReceiptPoint: usedReceipt?.paymentPoint,
                                                            voidReceiptAmount: usedReceipt?.paymentAmount,
                                                            voidReceiptModule: usedReceipt?.paymentModule,
                                                            voidReceiptHandler: usedReceipt?.paymentHandler
                                                        }
                                                        paymentFields.voidReceipt = voidReceiptDetails
                                                        if (companyRecord?.status === 'admin') {
                                                            setAlertState('error')
                                                            setAlert('Payment Receipt Number Already Used for the Selected Payment Point!')
                                                            setAlertTimeout(5000)
                                                            return
                                                        }
                                                    } else {
                                                        let voidReceipts = paymentReceipts.filter((payrec) => {
                                                            const payRecs = String(payrec?.paymentReceipt).split(',').map((rec) => {
                                                                if (rec.trim('').toLowerCase() === 'cash') {
                                                                    return rec.trim('')
                                                                } else {
                                                                    return Number(rec.trim(''))
                                                                }
                                                            }).filter((fltRec) => {
                                                                return fltRec !== 'cash'
                                                            })
                                                            let accRecs = String(accommodationFields.paymentReceipt).split(',').filter((rec) => {
                                                                return rec.trim('').toLowerCase() !== 'cash'
                                                            })
                                                            let accRecFiltered = accRecs.filter((fltRec) => {
                                                                // An earlier payment at this point already used a higher receipt
                                                                // number, so this one is out of sequence. The approver sees it as a
                                                                // void receipt. This used forEach, whose return is thrown away, so
                                                                // the check never found anything.
                                                                return payRecs.some((prtRec) => {
                                                                    return (
                                                                        String(fltRec).toLowerCase() !== 'cash' && Number(prtRec) > Number(fltRec)
                                                                        && payrec.paymentPoint === accommodationFields.payPoint && payrec.paymentDate < postingDate
                                                                    )
                                                                })
                                                            })
                                                            return accRecFiltered.length > 0
                                                        })

                                                        if (voidReceipts.length) {
                                                            foundVoidReceipt = true
                                                            voidReceiptDetails = {
                                                                voidReceipt: voidReceipts[0]?.paymentReceipt,
                                                                voidReceiptDate: voidReceipts[0]?.paymentDate,
                                                                voidReceiptPoint: voidReceipts[0]?.paymentPoint,
                                                                voidReceiptAmount: voidReceipts[0]?.paymentAmount,
                                                                voidReceiptModule: voidReceipts[0]?.paymentModule,
                                                                voidReceiptHandler: voidReceipts[0]?.paymentHandler
                                                            }
                                                            paymentFields.voidReceipt = voidReceiptDetails

                                                            // if (companyRecord?.status === 'admin'){
                                                            //     setAlertState('error')
                                                            //     setAlert('Payment Receipt Number Already Used for an Earlier Date for the Selected Payment Point!')
                                                            //     setAlertTimeout(5000)
                                                            //     return
                                                            // }
                                                        }
                                                    }
                                                    if (curApproval && curApproval?.approved) {
                                                        if (companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('allow_accommodation_posts') && !isOwnApproval(curApproval)) {
                                                            setAlertState('error')
                                                            setAlert('You are not allowed to post payments!')
                                                            setAlertTimeout(3000)
                                                            return
                                                        }
                                                    }
                                                    runApprovalWorkFlow(postingDate, curApproval, 'accommodation', 'postaccommodation', paymentFields, () => { postPayment(accommodationFields) }, curAccommodation.createdAt)
                                                    if (selectedUnPaidAccommodations.length) {
                                                        selectedUnPaidAccommodations.forEach((selectedAccommodation) => {
                                                            let accPaymentFields = {
                                                                paymentAmount: selectedAccommodation.paymentAmount,
                                                                payPoint: selectedAccommodation.payPoint,
                                                                paymentReceipt: selectedAccommodation.paymentReceipt,
                                                                accommodationAmount: selectedAccommodation.accommodationAmount,
                                                                imgId: selectedAccommodation.imgId,
                                                                viewLink: selectedAccommodation.viewLink,
                                                                downloadLink: selectedAccommodation.downloadLink,
                                                                createdAt: selectedAccommodation.createdAt
                                                            }
                                                            if (foundVoidReceipt) {
                                                                accPaymentFields.voidReceipt = voidReceiptDetails
                                                            }
                                                            runApprovalWorkFlow(postingDate, curApproval, 'accommodation', 'postaccommodation', accPaymentFields, () => { postPayment(accPaymentFields) }, selectedAccommodation.createdAt)
                                                        })
                                                    }
                                                } else {
                                                    setAlertState('error')
                                                    setAlert(
                                                        `Upload Payment Receipt!`
                                                    )
                                                    setAlertTimeout(5000)
                                                }
                                            } else {
                                                setActionMessage('')
                                                setAlertState('error')
                                                setAlert(
                                                    `All Fields Are Required! Kindly Fill All`
                                                )
                                                setAlertTimeout(5000)
                                            }
                                        } else {
                                            var ct = 0
                                            var requiredNo = Object.keys(accommodationFields).length - 3
                                            Object.keys(accommodationFields).forEach((field) => {
                                                if (accommodationFields[field]) {
                                                    ct++
                                                }
                                            })
                                            if (ct === requiredNo) {
                                                if (!accommodationFields.posted) {
                                                    postAccommodation()
                                                }
                                                accommodationFields.posted = true
                                            } else {
                                                setActionMessage('')
                                                setAlertState('error')
                                                setAlert(
                                                    `All Fields Are Required! Kindly Fill All`
                                                )
                                                setAlertTimeout(5000)
                                            }
                                        }
                                    } else {
                                        setAlertState('error')
                                        setAlert('You are not allowed to post payments for this employee!')
                                        setAlertTimeout(3000)
                                    }
                                }
                            }}
                        >{(fillmode === 'payment') ?
                            (curApproval ? (curApproval.approved ? 'Make Payment' : (isApprover ? 'Approve Request' : 'Request Approval')) : (isApprover ? 'Approve Request' : 'Request Approval')) :
                            accommodationStatus
                            }</div>}
                        {postingProgress && postingProgress.status === 'in-progress' && (
                            <div className='posting-progress-note' style={{ fontSize: '0.85em', color: '#666', marginTop: 4 }}>
                                {postingProgress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries...' : 'Posting ledger entries...'} ({postingProgress.completed || 0}/{postingProgress.total || 1})
                            </div>
                        )}
                        {salesOpts === 'customers' && <div className='yesbtn salesyesbtn'
                            style={{
                                cursor: (customerFields.fullName && customerFields.phoneNo && !customerFields.posted) ? 'pointer' : 'not-allowed'
                            }}
                            onClick={() => {
                                if (customerFields.fullName && customerFields.phoneNo) {
                                    if (String(customerFields.phoneNo).split('').length === 11) {
                                        if (((customers || [])?.map((customer) => { return customer.phoneNo })).includes(customerFields.phoneNo)) {
                                            setActionMessage('')
                                            setAlertState('error')
                                            setAlert(
                                                `Customer has been created before. The customer already exists!`
                                            )
                                            setAlertTimeout(8000)
                                        } else {
                                            if (!customerFields.posted) {
                                                addCustomers()
                                            }
                                            customerFields.posted = true
                                        }
                                    } else {
                                        setActionMessage('')
                                        setAlertState('error')
                                        setAlert(
                                            `Please enter a valid phone number!`
                                        )
                                        setAlertTimeout(5000)
                                    }
                                } else {
                                    setActionMessage('')
                                    setAlertState('error')
                                    setAlert(
                                        `Customer Name and Phone No Fields are Required!`
                                    )
                                    setAlertTimeout(10000)
                                }
                            }}
                        >{customerStatus}</div>}
                    </div>}
                </div>
            </div>
        </>
    )
}

export default Accommodation
