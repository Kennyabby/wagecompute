import './Expenses.css'
import { useEffect, useContext, useState, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { syncPendingChanges } from '../../Resources/offlineSync';
import useOpenApproval from '../../Resources/useOpenApproval'
import ContextProvider from '../../Resources/ContextProvider'
import { currentDayWindow } from '../../Resources/viewWindow'
import ApprovalDatesPanel from '../../Resources/ApprovalDatesPanel/ApprovalDatesPanel';
// import { useInventory } from '../../Resources/InventoryContext';
// import { useAttendance } from '../../Resources/AttendanceContext';
// import { useApproval } from '../../Resources/ApprovalContext';

import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../utils/exportAddress';
import { MdAdd, MdArrowBack } from 'react-icons/md'
import { FaPlus } from "react-icons/fa";
import { FaTableCells, FaPrint } from 'react-icons/fa6'
import { FaAngleDown, FaAngleUp } from "react-icons/fa";
import ExpensesReport from './ExpensesReport/ExpensesReport'
import { exportExpenseDocumentToPDF } from '../DashView/pdfUtils'
import { postWithResumability, usePostingOperationProgress } from '../../Resources/postingOperations';
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox';

const Expenses = () => {

    const { storePath,
        server,
        fetchServer, intervalPeriod,
        companyRecord, paymentMethods,
        company, getDate,
        setAlert, setAlertState, setAlertTimeout, expenses, setExpenses, getExpenses, allowBacklogs, getSessionStart,
        chartOfAccounts, attendance, getAttendance, months, monthDays, employees, getEmployees,
        approvals, getApprovals, postApprovalUpdate, runApprovalWorkFlow, canApproveSection,
        showApprovalBox, setShowApprovalBox,
        removeApproval, curApproval, setCurApproval, setApprovalStatus, setApprovalMessage,
    } = useContext(ContextProvider)


    const [expensesStatus, setExpensesStatus] = useState('Post Expenses')
    const [expensesDate, setExpensesDate] = useState(new Date(Date.now()).toISOString().slice(0, 10))
    const [curExpense, setCurExpense] = useState(null)
    const [deleteCount, setDeleteCount] = useState(0)

    // Deep-link from the General Ledger table (Journals module):
    // ?openGlSource=Expenses:<expenseId> auto-opens that record's view panel.
    const glLocation = useLocation()
    const glDeepLinkAppliedRef = useRef(false)
    const [glDeepLinkTargetKey, setGlDeepLinkTargetKey] = useState(null)
    const expenseCardRefs = useRef({})
    useEffect(() => {
        if (glDeepLinkAppliedRef.current) return;
        const params = new URLSearchParams(glLocation.search)
        const openGlSource = params.get('openGlSource') || ''
        if (!openGlSource.startsWith('Expenses:')) return;
        const targetId = openGlSource.split(':')[1]
        const match = (expenses || []).find((e) => String(e._id) === String(targetId))
        if (match) {
            glDeepLinkAppliedRef.current = true
            handleViewClick(match)
            setGlDeepLinkTargetKey(match.createdAt)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expenses])

    // Runs after every render (no dep array) until the target card's ref
    // shows up, since the list only renders once expenses is loaded.
    // No dependency list on purpose: it runs after each render until the target
    // row has been drawn (it may load later than the jump), then clears the
    // target, which stops it. With a list, a late row would never scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!glDeepLinkTargetKey) return;
        const el = expenseCardRefs.current[glDeepLinkTargetKey]
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('gl-deep-link-highlight')
        setTimeout(() => el.classList.remove('gl-deep-link-highlight'), 2500)
        setGlDeepLinkTargetKey(null)
    })
    const [expensesPostingOperationId, setExpensesPostingOperationId] = useState(null)
    const expensesPostingProgress = usePostingOperationProgress(expensesPostingOperationId)
    const [isView, setIsView] = useState(false)
    const [showReport, setShowReport] = useState(false)
    const [isSyncing, setIsSyncing] = useState(false)
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
    const [expenseFrom, setExpenseFrom] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 2).toISOString().slice(0, 10))
    const [expenseTo, setExpenseTo] = useState(new Date(Date.now()).toISOString().slice(0, 10))
    const [reportExpense, setReportExpense] = useState(null)
    const [expenseCode, setExpenseCode] = useState(null)
    const [allExpenseAccounts, setAllExpenseAccounts] = useState([])
    const [showExpenseModal, setShowExpenseModal] = useState(false)
    const [salaryDetails, setSalaryDetails] = useState(null)
    const [expenseFilter, setExpenseFilter] = useState('')
    const [expenseAccount, setExpenseAccount] = useState({})
    const [expenseApprovals, setExpenseApprovals] = useState([])
    // Split, badge-facing counterparts to expenseApprovals (left untouched,
    // it deliberately mixes pending+approved for the existing merged list
    // view). Approved is visible only to whoever raised the request or an
    // admin, matching SideNav's green-badge visibility rule.
    const [expensePending, setExpensePending] = useState([])
    const [expenseApproved, setExpenseApproved] = useState([])
    const isExpenseApprover = companyRecord?.status === 'admin' || canApproveSection('expense', 'postexpense')
        || companyRecord?.permissions?.includes('all')
        || companyRecord?.permissions?.includes('approve_postexpense')

    const emptyExpenseLine = { description: '', quantity: 1, unitPrice: '' }
    // Split-bill: an expense's payment can be divided across multiple
    // payment methods in one submission, one {payPoint, amount} per leg,
    // summing to expensesAmount (enforced in addExpenses). expensesBank is
    // still set (to the first/primary leg) on submit for every existing
    // reader of that single field (deriveExpenseEntries falls back to it
    // for legacy docs, reports/pdfUtils display it), paymentMethods is the
    // authoritative source once present.
    const emptyPaymentMethod = { payPoint: '', amount: '' }
    const defaultFields = {
        expensesDepartment: '',
        expensesHandler: '',
        expenseCategory: '',
        expensesAmount: '',
        expensesBank: '',
        paymentMethods: [{ ...emptyPaymentMethod }],
        expensesVendor: '',
        expensesDescription: '',
        // Line items replace the old free-text-only description, each
        // line's amount is derived (quantity * unitPrice), never entered
        // directly, and the sum must equal expensesAmount before posting
        // (enforced in addExpenses). expensesDescription is still populated
        // (auto-joined from these lines) since deriveExpenseEntries and
        // ExpensesReport already read it for the GL note/summary.
        expenseLines: [{ ...emptyExpenseLine }],
    }

    const [payPoints, setPayPoints] = useState([])
    const [fields, setFields] = useState({ ...defaultFields })
    const departments = ['Admin']
    const [expensesCategory, setExpensesCategory] = useState([])

    useEffect(() => {
        storePath('expenses')
        document.title = 'Expenses | Enterprise Compute Central'
    }, [storePath])

    useEffect(() => {
        // Only payment methods assigned to Expense in Settings show up here.
        const expensePayPoints = paymentMethods.filter((pay) => !Array.isArray(pay.modules) || pay.modules.includes('expense'))
        const payPoints = expensePayPoints.map((pay) => pay.name)
        setPayPoints(payPoints)
        setExpenseAccount(expensePayPoints.find((pay) => pay.isExpenseAccount) || expensePayPoints[0] || {})
    }, [paymentMethods])

    useEffect(() => {
        const expenseLedger = chartOfAccounts.find((acc) => {
            return acc.name === 'Expenses'
        })
        if (expenseLedger) {
            setExpenseCode(expenseLedger['g/l code'])
            var allExpenseAccounts = expenseLedger.accounts
            setAllExpenseAccounts(allExpenseAccounts)
            var expensesCategory = allExpenseAccounts.filter((account) => {
                return ![null, undefined].includes(account.type)
            })
            setExpensesCategory(expensesCategory)
        }
    }, [chartOfAccounts])

    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(() => {
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        // getEmployees(cmp_val)
        // getExpenses(cmp_val)
        // getAttendance(cmp_val)
        const intervalId = setInterval(() => {
            if (cmp_val) {
                getEmployees(cmp_val)
                getExpenses(cmp_val)
                getAttendance(cmp_val)
            }
        }, intervalPeriod)
        return () => clearInterval(intervalId);
        // getAttendance, getEmployees, getExpenses are remade on every render, so
        // listing them would rerun this each render. The listed values are the real
        // triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, intervalPeriod])

    // An approval the server posted the moment it was finally approved
    // (Settings > Approval Rules) shows up in the list straight away.
    useEffect(() => {
        const refresh = (event) => { if (event.detail?.module === 'expense' && company) getExpenses(company) }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // getExpenses is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])

    useEffect(() => {
        setExpenseApprovals((approvals || []).filter((approval) => (
            approval.module === 'expense' &&
            approval.section === 'postexpense'
        )))
    }, [approvals])

    useEffect(() => {
        const isMine = (appr) => (
            companyRecord?.status === 'admin'
            || companyRecord?.access === 'admin'
            || companyRecord?.permissions?.includes('all')
            || appr.handlerId === companyRecord?.emailid
        )
        setExpensePending((approvals || []).filter((appr) => (
            appr.module === 'expense' && appr.section === 'postexpense'
            && !appr.approved && !appr.message
        )))
        setExpenseApproved((approvals || []).filter((appr) => (
            appr.module === 'expense' && appr.section === 'postexpense'
            && appr.approved && isMine(appr)
        )))
    }, [approvals, companyRecord?.emailid, companyRecord?.status, companyRecord?.access, companyRecord?.permissions])

    const handleSyncOfflineExpenses = async () => {
        if (!company || !companyRecord?.emailid) return;
        setIsSyncing(true);
        setAlertState('info');
        setAlert('Syncing offline Expenses changes...');
        setAlertTimeout(10000);
        try {
            const results = await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
            const cmp_val = window.localStorage.getItem('sessn-cmp');
            if (cmp_val) {
                await Promise.all([
                    getExpenses(cmp_val),
                    getEmployees(cmp_val),
                    getAttendance(cmp_val)
                ]).catch(() => { });
            };

            if (Array.isArray(results)) {
                const failed = results.filter(r => r.status === 'error');
                if (failed.length) {
                    setAlertState('error');
                    setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                    setAlertTimeout(5000);
                } else {
                    setAlertState('success');
                    setAlert('Offline Expenses Sync complete');
                    setAlertTimeout(1000);
                }
            } else {
                setAlertState('success');
                setAlert('Offline Expenses Sync complete');
                setAlertTimeout(1000);
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Offline Expenses Sync failed. Please try again.');
            setAlertTimeout(1000);
        } finally {
            setIsSyncing(false);
        }
    }

    useEffect(() => {
        const isNonAdmin = companyRecord?.status !== 'admin' && !allowBacklogs
        const today = currentDayWindow(getSessionStart).end
        const dayStart = currentDayWindow(getSessionStart).start
        if (isNonAdmin) {
            setExpenseFrom(dayStart)
            setExpenseTo(today)
        } else {
            if (!expenseFrom) setExpenseFrom(new Date(new Date().getFullYear(), new Date().getMonth(), 2).toISOString().slice(0, 10))
            if (!expenseTo) setExpenseTo(today)
        }
        // Sets the default date range when the user or backlog access changes.
        // Listing the dates would reset a non-admin's range each time it is set.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyRecord, allowBacklogs])

    useEffect(() => {
        const selectedMonthFrom = expenseFrom.split('-')[1]
        const selectedYearFrom = expenseFrom.split('-')[0]
        const selectedMonthTo = expenseTo.split('-')[1]
        const selectedYearTo = expenseTo.split('-')[0]

        const monthsList = []
        for (let year = Number(selectedYearFrom); year <= Number(selectedYearTo); year++) {
            const startMonth = year === Number(selectedYearFrom) ? Number(selectedMonthFrom) : 1
            const endMonth = year === Number(selectedYearTo) ? Number(selectedMonthTo) : 12
            for (let month = startMonth; month <= endMonth; month++) {
                monthsList.push({ year, month: months[month - 1] })
            }
        }

        const details = []
        monthsList.forEach((monthDetail) => {
            let monthlySalary = 0
            const { year, month } = monthDetail
            const salaryPostingDate = new Date(Number(year), months.indexOf(month), monthDays[month] + 1).toISOString().slice(0, 10)

            attendance.forEach((att) => {
                const { year, month, payees } = att
                payees.forEach((payee) => {
                    const postingDate = new Date(Number(year), months.indexOf(month), monthDays[month] + 1).toISOString().slice(0, 10)
                    if (monthDetail.month === month && monthDetail.year === Number(year)) {
                        var reportSalary = {}
                        const totalPay = Number(payee['Total Pay'] ? payee['Total Pay'] : 0)
                        const adjustment = Number(payee.adjustment) ? Number(payee.adjustment) : 0
                        const bonus = Number(payee['bonus']) ? Number(payee['bonus']) : 0
                        const penalties = Number(payee['penalties']) ? Number(payee['penalties']) : 0
                        const shortages = Number(payee['shortages']) ? Number(payee['shortages']) : 0
                        const debtDue = Number(payee['debtDue']) ? Number(payee['debtDue']) : 0
                        const prevDebt = Number(payee['prevDebt']) ? Number(payee['prevDebt']) : 0
                        const salaryAmount = totalPay + adjustment + bonus
                            - penalties - shortages - debtDue - prevDebt

                        reportSalary.postingDate = postingDate
                        reportSalary.docType = 'salary'
                        reportSalary.salaryAmount = Number(salaryAmount || 0)
                        monthlySalary += Number(salaryAmount || 0)
                    }
                })
            })

            const detail = {
                "expensesDepartment": "Admin",
                "expensesHandler": "1",
                "expenseCategory": "Salary & Wages",
                "expensesBank": expenseAccount?.name || '',
                "expensesAmount": monthlySalary,
                "expensesVendor": "EMPLOYEES / STAFFS",
                "expensesDescription": `Salary and Wages for ${month} ${year}`,
                "postingDate": salaryPostingDate,
                "createdAt": Date.now()
            }
            details.push(detail)
        })
        setSalaryDetails(details)
        // monthDays, months are remade on every render, so listing them would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attendance, expenseFrom, expenseTo, expenseAccount])

    const handleExpensesEntry = (e) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value

        if (name) {
            setFields((fields) => {
                return { ...fields, [name]: value }
            })
        }
    }

    const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100

    const updateExpenseLine = (index, field, value) => {
        setFields((prev) => {
            const lines = [...(prev.expenseLines || [])]
            lines[index] = { ...lines[index], [field]: value }
            return { ...prev, expenseLines: lines }
        })
    }

    const addExpenseLine = () => {
        setFields((prev) => ({ ...prev, expenseLines: [...(prev.expenseLines || []), { ...emptyExpenseLine }] }))
    }

    const removeExpenseLine = (index) => {
        setFields((prev) => {
            const lines = (prev.expenseLines || []).filter((_, i) => i !== index)
            return { ...prev, expenseLines: lines.length ? lines : [{ ...emptyExpenseLine }] }
        })
    }

    const getExpenseLinesTotal = (lines = []) => round2(
        lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0), 0)
    )

    const addPaymentMethodRow = () => {
        setFields((prev) => ({ ...prev, paymentMethods: [...(prev.paymentMethods || []), { ...emptyPaymentMethod }] }))
    }

    const removePaymentMethodRow = (index) => {
        setFields((prev) => {
            const rows = (prev.paymentMethods || []).filter((_, i) => i !== index)
            return { ...prev, paymentMethods: rows.length ? rows : [{ ...emptyPaymentMethod }] }
        })
    }

    const updatePaymentMethodRow = (index, field, value) => {
        setFields((prev) => {
            const rows = [...(prev.paymentMethods || [])]
            rows[index] = { ...rows[index], [field]: value }
            return { ...prev, paymentMethods: rows }
        })
    }

    const getPaymentMethodsTotal = (rows = []) => round2(
        rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
    )

    const handleViewClick = (exp) => {
        setIsView(true)
        setCurApproval(null)
        setCurExpense(exp)
        // Legacy expenses (posted before split-bill existed) only have the
        // single expensesBank field, synthesize a one-row paymentMethods
        // array so they still display correctly instead of showing an
        // empty payment methods list.
        const paymentMethods = Array.isArray(exp.paymentMethods) && exp.paymentMethods.length
            ? exp.paymentMethods
            : (exp.expensesBank ? [{ payPoint: exp.expensesBank, amount: exp.expensesAmount }] : [{ ...emptyPaymentMethod }])
        setFields({ ...exp, paymentMethods })
    }

    useEffect(() => {
        if (curExpense) {
            setExpensesDate(curExpense.postingDate)
            setIsView(true)
        } else {
            if (curApproval) {
                setExpensesDate(curApproval.postingDate)
            } else {
                setExpensesDate(new Date(Date.now()).toISOString().slice(0, 10))
            }
        }
    }, [curExpense, curApproval])

    useEffect(() => {
        if (isView || curExpense) {
            setMobileDetailOpen(true)
        }
    }, [isView, curExpense])

    useEffect(() => {
        if (curApproval) {
            setCurExpense(null)
            setFields({ ...curApproval.data})
            setIsView(true)         
            setExpensesDate(curApproval.postingDate)               
        }
    }, [curApproval])
    useOpenApproval('expense', setCurApproval)

    const postExpense = async () => {
        setExpensesStatus('Posting Expenses...')
        setAlertState('info')
        setAlert('Posting Expenses...')
        setAlertTimeout(5000)
        const newExpense = {
            ...fields,
            postingDate: expensesDate,
            createdAt: Date.now()
        }
        const newExpenses = [newExpense, ...expenses]
        const resps = await fetchServer("POST", {
            database: company,
            collection: "Expenses",
            update: {
                ...newExpense,
                approvedBy: curApproval?.approvedBy || companyRecord?.emailid
            }
        }, "createDoc", server)

        if (resps.err) {
            console.log(resps.mess)
            setAlertState('info')
            setAlert(resps.mess)
            setAlertTimeout(5000)
            setExpensesStatus('Post Expenses')
        } else {
            setExpensesStatus('Post Expenses')
            setExpenses(newExpenses)
            setCurExpense(newExpense)
            setIsView(true)
            setFields({ ...newExpense })
            setCurApproval(null)
            setAlertState('success')
            setAlert('Expenses Record Posted Successfully!')
            setAlertTimeout(1000)
            getExpenses(company)
            getApprovals(company, companyRecord)
        }
    }
    const addExpenses = async () => {
        const paymentRows = (fields.paymentMethods || []).filter((row) => row.payPoint || Number(row.amount))
        if (fields.expensesAmount && fields.expenseCategory &&
            fields.expensesDepartment && fields.expensesHandler &&
            fields.expensesVendor && paymentRows.length
        ) {
            const lines = (fields.expenseLines || []).filter((line) => line.description || Number(line.quantity) || Number(line.unitPrice))
            if (!lines.length) {
                setAlertState('error')
                setAlert('Add at least one item line (Description, Qty, Unit Price).')
                setAlertTimeout(4000)
                return
            }
            const linesTotal = getExpenseLinesTotal(lines)
            const expenseAmount = round2(fields.expensesAmount)
            if (Math.abs(linesTotal - expenseAmount) > 0.01) {
                setAlertState('error')
                setAlert(`Item lines total ₦${linesTotal.toLocaleString()} but Expenses Amount is ₦${expenseAmount.toLocaleString()}. They must match before posting.`)
                setAlertTimeout(6000)
                return
            }
            if (paymentRows.some((row) => !row.payPoint || !(Number(row.amount) > 0))) {
                setAlertState('error')
                setAlert('Select a payment method and enter an amount greater than zero for every payment row.')
                setAlertTimeout(4000)
                return
            }
            const paymentTotal = getPaymentMethodsTotal(paymentRows)
            if (Math.abs(paymentTotal - expenseAmount) > 0.01) {
                setAlertState('error')
                setAlert(`Payment methods total ₦${paymentTotal.toLocaleString()} but Expenses Amount is ₦${expenseAmount.toLocaleString()}. They must match before posting.`)
                setAlertTimeout(6000)
                return
            }
            // expensesDescription is auto-derived from the lines (rather than
            // typed separately), deriveExpenseEntries (GL note) and
            // ExpensesReport still read this field, so keep it populated.
            const derivedDescription = lines.map((line) => line.description).filter(Boolean).join(', ')
            const nextFields = {
                ...fields,
                expenseLines: lines,
                expensesDescription: derivedDescription || fields.expensesDescription,
                paymentMethods: paymentRows,
                // Kept in sync (first/primary leg) for every existing reader
                // of this single field, deriveExpenseEntries's legacy
                // fallback, reports, printed documents.
                expensesBank: paymentRows[0].payPoint,
            }
            setFields(nextFields)
            const newExpense = {
                ...nextFields,
                postingDate: expensesDate,
                createdAt: Date.now()
            }
            await runApprovalWorkFlow(expensesDate, curApproval, 'expense', 'postexpense', newExpense, postExpense)
            setExpensesStatus('Post Expenses')
        } else {
            setAlertState('error')
            setAlert('All Fields Are Required! Kindly Fill All.')
            setAlertTimeout(5000)
        }
    }

    const deleteExpenses = async (expense) => {
        if (deleteCount === expense.createdAt) {
            setAlertState('info')
            setAlert('Deleting Expenses...')
            const resps = await postWithResumability({
                database: company,
                collection: "Expenses",
                update: { createdAt: expense.createdAt }
            }, "removeDoc", server)
            setExpensesPostingOperationId(resps.operationId || null)
            if (resps.err) {
                console.log(resps.mess)
                setAlertState('info')
                setAlert(resps.mess)
                setAlertTimeout(5000)
            } else {
                setIsView(false)
                setCurExpense(null)
                setFields({ ...defaultFields })
                setAlertState('success')
                // /removeDoc reverses any posted GL entries for this expense
                // before deleting it (server-side, aborts the delete instead
                // of ever leaving the ledger inconsistent), the original
                // toast gave no indication of that, reading identically to
                // "deleted, ledger untouched".
                setAlert('Expense deleted and its ledger entries reversed.')
                setAlertTimeout(2000)
                setDeleteCount(0)
                getExpenses(company)
            }
        } else {
            setDeleteCount(expense.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }

    const calculateReportExpense = () => {
        var filteredReportExpenses = [...(salaryDetails || []), ...expenses].sort((a, b) => {
            const first = new Date(a.postingDate)
            const second = new Date(b.postingDate)
            return second - first
        }).filter((ftrexpense) => {
            const expPostingDate = new Date(ftrexpense.postingDate).getTime()
            const fromDate = new Date(expenseFrom).getTime()
            const toDate = new Date(expenseTo).getTime()
            if (expPostingDate >= fromDate && expPostingDate <= toDate
            ) {
                if (expenseFilter) {
                    if (ftrexpense.expenseCategory === expenseFilter) {
                        return ftrexpense
                    }
                } else {
                    return ftrexpense
                }
            }
            return false
        })
        setReportExpense(filteredReportExpenses)
    }

    const addExpenseCategory = async (newExpenseAccount) => {
        setAlertState('info')
        setAlert('Creating New Expense Account...')
        setAlertTimeout(100000)
        const resp = await fetchServer("POST", {
            database: company,
            collection: "ChartOfAccounts",
            prop: [{ 'name': 'Expenses' }, { accounts: [...allExpenseAccounts || [], newExpenseAccount] }]
        }, "updateOneDoc", server)
        if (resp.err) {
            setAlertState('error')
            setAlert(resp.mess || 'Could not create new category. No internet connection!')
            setAlertTimeout(5000)
            return
        } else {
            setAlertState('success')
            setAlert('New Expense Account Has Been Added!')
            setAlertTimeout(3000)
            return
        }
    }

    const printToPDF = (e) => {
        const element = e.target.parentElement.parentElement
        const options = {
            margin: 0.1,
            filename: `EXPENSE DESCRIPTION.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Expense Description', () => html2pdf().set(options).from(element).save());
    };

    // PO is available as soon as the expense exists; Payment Invoice too.
    // Per the confirmed one-step flow, an Expense settles in full the moment
    // it's submitted, so there's no separate "mark as paid" gate here (unlike
    // Purchase, which now has one). Both print together once saved.
    const printExpenseDocument = async (expenseRecord, type) => {
        setAlertState('info')
        setAlert('Generating expense document...')
        setAlertTimeout(100000)
        try {
            const made = await exportExpenseDocumentToPDF({
                type,
                title: type === 'expenseInvoice' ? 'PAYMENT INVOICE' : 'PURCHASE ORDER',
                companyRecord,
                fields: expenseRecord,
                entries: expenseRecord.expenseLines || [],
                expenseDate: expenseRecord.postingDate,
                curApproval,
                getDate,
                server,
                fetchServer,
            })
            if (made === false) {
                setAlertState('info')
                setAlert('Export cancelled.')
                setAlertTimeout(1500)
                return
            }
            setAlertState('success')
            setAlert('Document generated successfully!')
            setAlertTimeout(1000)
        } catch (error) {
            console.error('Error generating expense document:', error)
            setAlertState('error')
            setAlert('Failed to generate expense document. Please try again.')
            setAlertTimeout(5000)
        }
    };

    const displayExpenses = [...expenseApprovals, ...(salaryDetails || []), ...expenses]

    return (
        <>
            <div className={`expenses expenses-page${mobileDetailOpen ? ' mobile-detail-open' : ''}`}>
                {showApprovalBox && <ApprovalBox
                    onClose={() => {
                        setShowApprovalBox(false)
                        setApprovalStatus(false)
                        setApprovalMessage('')
                    }}
                    module={'expense'}
                    section={'postexpense'}
                    postApprovalUpdate={() => {
                        postApprovalUpdate(company, 'expense', 'postexpense', curApproval)
                    }}
                />}
                {showReport && <ExpensesReport
                    reportExpense={reportExpense}
                    multiple={true}
                    setShowReport={(value) => {
                        setShowReport(value)
                    }}
                    fromDate={expenseFrom}
                    toDate={expenseTo}
                // selectedMonth={selectedMonth}
                // selectedYear={selectedYear}
                />}
                <div className='purlst'>
                    <div className='expenses-sidebar-intro'>
                        <button
                            type='button'
                            className='mobile-detail-trigger'
                            onClick={() => {
                                setMobileDetailOpen(true)
                            }}
                        >
                            Open Workspace
                        </button>
                        <div className='expenses-kicker'>Admin Costs</div>
                        <h2 className='expenses-title'>Expenses</h2>
                        <p className='expenses-copy'>
                            Review posted costs, sync offline changes, and filter the ledger window from a cleaner split layout.
                        </p>
                        <div className='expenses-stat-row'>
                            <div className='expenses-stat-card'>
                                <span>Posted Records</span>
                                <strong>{expenses.length}</strong>
                            </div>
                            {expensePending.length > 0 && <div className='expenses-stat-card'>
                                <span>Pending Approvals</span>
                                <strong>{expensePending.length}</strong>
                            </div>}
                            {expenseApproved.length > 0 && <div className='expenses-stat-card'>
                                <span>Approved (awaiting posting)</span>
                                <strong style={{ color: '#1d6b2f' }}>{expenseApproved.length}</strong>
                            </div>}
                            {/* <div className='expenses-stat-card'>
                                <span>Salary Entries</span>
                                <strong>{salaryDetails?.length || 0}</strong>
                            </div> */}
                        </div>
                        <ApprovalDatesPanel sections={[
                            { label: 'Expenses', pending: expensePending, approved: expenseApproved },
                        ]} />
                    </div>
                    {companyRecord.status === 'admin' && <FaTableCells
                        className='allslrepicon'
                        onClick={() => {
                            calculateReportExpense()
                            if (expenseTo && expenseFrom) {
                                setShowReport(true)
                            }
                        }}
                    />}
                    <div className='expenses-left-filter-bar'>
                        <div className='expenses-left-filter-card'>
                            <div className='expenses-left-filter-label'>Date From</div>
                            <input
                                className='expenses-left-date-input'
                                name='expensesfrom'
                                type='date'
                                placeholder='From'
                                value={expenseFrom}
                                disabled={!(companyRecord?.status === 'admin' || allowBacklogs)}
                                min={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).start : undefined}
                                max={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).end : undefined}
                                onChange={(e) => {
                                    const val = e.target.value
                                    if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                        const dayStart = currentDayWindow(getSessionStart).start
                                        const today = currentDayWindow(getSessionStart).end
                                        if (new Date(val).getTime() < new Date(dayStart).getTime()) {
                                            setExpenseFrom(dayStart)
                                        } else if (new Date(val).getTime() > new Date(today).getTime()) {
                                            setExpenseFrom(today)
                                        } else {
                                            setExpenseFrom(val)
                                        }
                                    } else {
                                        setExpenseFrom(val)
                                    }
                                }}
                            />
                        </div>
                        <div className='expenses-left-filter-card'>
                            <div className='expenses-left-filter-label'>Date To</div>
                            <input
                                className='expenses-left-date-input'
                                name='expensesto'
                                type='date'
                                placeholder='To'
                                value={expenseTo}
                                disabled={!(companyRecord?.status === 'admin' || allowBacklogs)}
                                min={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).start : undefined}
                                max={companyRecord?.status !== 'admin' && !allowBacklogs ? currentDayWindow(getSessionStart).end : undefined}
                                onChange={(e) => {
                                    const val = e.target.value
                                    if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                        const dayStart = currentDayWindow(getSessionStart).start
                                        const today = currentDayWindow(getSessionStart).end
                                        if (new Date(val).getTime() < new Date(dayStart).getTime()) {
                                            setExpenseTo(dayStart)
                                        } else if (new Date(val).getTime() > new Date(today).getTime()) {
                                            setExpenseTo(today)
                                        } else {
                                            setExpenseTo(val)
                                        }
                                    } else {
                                        setExpenseTo(val)
                                    }
                                }}
                            />
                        </div>
                    </div>
                    <div className='expenses-left-action-row'>
                        <button className="expenses-left-sync-btn" onClick={handleSyncOfflineExpenses} disabled={isSyncing}>{isSyncing ? 'Syncing...' : 'Sync()'}</button>
                    </div>
                    {companyRecord.status === 'admin' && <div className='expenses-left-select-wrap'>
                        <select
                            className='expenses-left-select'
                            name='employeeId'
                            type='text'
                            value={expenseFilter}
                            onChange={(e) => {
                                setExpenseFilter(e.target.value)
                            }}
                        >
                            <option value=''>Select Expense Filter</option>
                            {expensesCategory.sort((a, b) => a - b).map((category, index) => {
                                return (
                                    <option key={index} value={category.name}>{`${category.name} ${category['g/l code']}`}</option>
                                )
                            })}
                        </select>
                    </div>}
                    {displayExpenses.filter((expfltr) => {
                        // Allow approval records through regardless of date bounds
                        if (expfltr?.module === 'expense' && expfltr?.section === 'postexpense') {
                            return expfltr
                        }

                        if (expfltr.postingDate >= expenseFrom && expfltr.postingDate <= expenseTo) {
                            if (expenseFilter) {
                                if (expfltr.expenseCategory === expenseFilter) {
                                    return expfltr
                                }
                            } else {
                                return expfltr
                            }
                        }
                        return false
                    }).sort((a, b) => {
                        const first = new Date(a.postingDate)
                        const second = new Date(b.postingDate)
                        return second - first
                    }).map((exp, index) => {
                        if (exp.isApproval) {
                            const { createdAt, postingDate, message, handlerId, approved, approvers } = exp
                            var textColor = 'red'
                            if (approved) {
                                textColor = 'green'
                            }
                            return (
                                <div className={'dept sldept' + (curApproval?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    onClick={(e) => {
                                        setCurApproval(exp)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <div>Approval Type: <b>{'EXPENSE'}</b></div>
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                        <div>Approval Status: <b style={{ color: textColor }}>{message ? 'REJECTED' : (approved ? 'APPROVED' : 'AWAITING APPROVAL')}</b></div>
                                        {message && <div>Message: <b>{message}</b></div>}
                                        <div className='deptdesc'>{`Requested By ID:`} <b>{`${handlerId}`}</b></div>
                                        {approvers?.length &&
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
                                                ## EXPENSE VERIFIED ##
                                            </div>
                                        }
                                    </div>
                                    {(curApproval?.createdAt === createdAt) &&
                                        (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('print_purchase_doc')) && (
                                        <div className='purchase-doc-print-actions' onClick={(e) => e.stopPropagation()}>
                                            <button type='button' onClick={() => printExpenseDocument({ ...(exp.data || {}), createdAt, postingDate: postingDate || exp.data?.postingDate }, 'expensePO')}>Print PO</button>
                                            <button type='button' onClick={() => printExpenseDocument({ ...(exp.data || {}), createdAt, postingDate: postingDate || exp.data?.postingDate }, 'expenseInvoice')}>Print Invoice</button>
                                        </div>
                                    )}
                                    {(companyRecord.status === 'admin') && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={async () => {
                                            setAlertState('info')
                                            setAlert('Deleting Approval Data...')
                                            setAlertTimeout(100000)

                                            const resp = await removeApproval(company, 'expense', postExpense, {
                                                createdAt: createdAt,
                                                postingDate: postingDate
                                            })

                                            if (resp.completed) {
                                                setAlertState('success')
                                                setAlert('Deleted Approval Data Successfully!')
                                                setAlertTimeout(1000)
                                                setCurExpense(null)
                                                setCurApproval(null)
                                            }

                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )
                        } else {                        
                            const {
                                createdAt, postingDate,
                                expensesAmount, expensesDepartment,
                                expenseCategory, expensesHandler, expensesVendor,
                                expensesDescription
                            } = exp
                            var handlerName = ''
                            employees.forEach((emp) => {
                                if (emp.i_d === expensesHandler) {
                                    handlerName = `${emp.firstName} ${emp.lastName}`
                                }
                            })
                            return (
                                <div className={'dept' + (curExpense?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    ref={(el) => { if (el && createdAt) expenseCardRefs.current[createdAt] = el; }}
                                    onClick={(e) => {
                                        handleViewClick(exp)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <p data-report-address style={{ display: 'none', margin: '0 0 6px', fontSize: 12 }} />
                                        {(curExpense?.createdAt === createdAt && curExpense.showDetails) &&
                                            <FaPrint
                                                className='desc-btn-top'
                                                onClick={(e) => { printToPDF(e) }}
                                            />
                                        }
                                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('print_purchase_doc')) && (
                                            // Available on every posted expense card directly, printing a PO/
                                            // Payment Invoice shouldn't require first expanding the card's details.
                                            <div className='purchase-doc-print-actions' onClick={(e) => e.stopPropagation()}>
                                                <button type='button' onClick={() => printExpenseDocument(exp, 'expensePO')}>Print PO</button>
                                                <button type='button' onClick={() => printExpenseDocument(exp, 'expenseInvoice')}>Print Invoice</button>
                                            </div>
                                        )}
                                        {(curExpense?.createdAt === createdAt && curExpense.showDetails) ?
                                            (<FaAngleUp
                                                className='desc-btn-bottom'
                                                onClick={() => {
                                                    setCurExpense((curExpense) => {
                                                        return { ...curExpense, showDetails: false }
                                                    })
                                                }}
                                            />)
                                            : (curExpense?.createdAt === createdAt && <FaAngleDown
                                                className='desc-btn-bottom'
                                                onClick={() => {
                                                    setCurExpense((curExpense) => {
                                                        return { ...curExpense, showDetails: true }
                                                    })
                                                }}
                                            />)}
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>                                       
                                        <div>Expenses Department: <b>{expensesDepartment}</b></div>
                                        <div>Expenses Category: <b>{expenseCategory}</b></div>
                                        <div>Expenses Amount: <b>{'₦' + (Number(expensesAmount)).toLocaleString()}</b></div>
                                        <div className='deptdesc'>{`Expenses Handled By:`} <b>{`${handlerName}`}</b></div>
                                        {(curExpense?.createdAt === createdAt && curExpense?.showDetails) && <div>
                                            <div>Expenses Vendor: <b>{expensesVendor}</b></div>
                                            <div className='exp-desc'>Description of Items:</div>
                                            <pre className='exp-dets'>{expensesDescription}</pre>
                                        </div>}
                                    </div>
                                    {(companyRecord.status === 'admin') && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={() => {
                                            setAlertState('info')
                                            setAlert('You are about to delete the selected Expense Record. Please Delete again if you are sure!')
                                            setAlertTimeout(5000)
                                            deleteExpenses(exp)
                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )
                        }
                    })}
                    {expensesPostingProgress && expensesPostingProgress.status === 'in-progress' && (
                        <div className='posting-progress-note' style={{ fontSize: '0.85em', color: '#666', marginTop: 4 }}>
                            {expensesPostingProgress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries...' : 'Posting ledger entries...'} ({expensesPostingProgress.completed || 0}/{expensesPostingProgress.total || 1})
                        </div>
                    )}
                </div>
                <div className='purinfo'>
                    <div className='expenses-detail-intro'>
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
                        <div className='expenses-kicker'>Entry Workspace</div>
                        <h2 className='expenses-detail-title'>{curApproval ? 'Expense Approval Request' : (isView ? 'Expense Details' : 'Post New Expense')}</h2>
                        <p className='expenses-copy'>
                            {isView
                                ? 'Inspect the selected expense details without changing the underlying posting behavior.'
                                : 'Capture vendor, handler, category, and bank details in the refreshed entry form.'}
                        </p>
                        {curExpense && <div className='expenses-active-meta'>
                            <span>{getDate(curExpense.postingDate)}</span>
                            <span>{curExpense.expenseCategory || 'No category'}</span>
                            <span>{'N' + Number(curExpense.expensesAmount || 0).toLocaleString()}</span>
                            <span>{curExpense.expensesDepartment || 'Admin'}</span>
                        </div>}
                    </div>
                    <div className='purinfocontent' onChange={handleExpensesEntry}>
                        <div className='formtitle padtitle'>
                            <div className={'frmttle'}>
                                {`EXPENSES ENTRY`}
                            </div>
                        </div>
                        <div className='inpcov'>
                            <div>Select Department</div>
                            <select
                                className='forminp'
                                name='expensesDepartment'
                                type='text'
                                value={fields.expensesDepartment}
                                disabled={isView}
                            >
                                <option value=''>Select Department</option>
                                {departments.map((dept, index) => {
                                    return (
                                        <option key={index} value={dept}>{dept}</option>
                                    )
                                })}
                            </select>
                        </div>
                        <div className='inpcov'>
                            <div>Vendor</div>
                            <input
                                className='forminp'
                                name='expensesVendor'
                                type='text'
                                placeholder='Vendor'
                                value={fields.expensesVendor}
                                disabled={isView}
                            />
                        </div>
                        <div className='inpcov'>
                            <div>Select Expenses Handler</div>
                            <select
                                className='forminp'
                                name='expensesHandler'
                                type='text'
                                value={fields.expensesHandler}
                                disabled={isView}
                            >
                                <option value=''>Select Expenses Handler</option>
                                {employees.map((employee) => {
                                    if (!isView) {
                                        if (!employee.dismissalDate) {
                                            return (
                                                <option
                                                    key={employee.i_d}
                                                    value={employee.i_d}
                                                >
                                                    {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                                </option>
                                            )
                                        }
                                    } else {
                                        return (
                                            <option
                                                key={employee.i_d}
                                                value={employee.i_d}
                                            >
                                                {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                            </option>
                                        )
                                    }
                                    return undefined
                                })}
                            </select>
                        </div>
                        <div className='inpcov'>
                            {(companyRecord.status === 'admin' || companyRecord?.permissions.includes('add_expense_category')) && <div><FaPlus
                                className='add-expense'
                                onClick={() => {
                                    setShowExpenseModal(true)
                                }}
                            /> Expense Account</div>}
                            <select
                                className='forminp'
                                name='expenseCategory'
                                type='text'
                                value={fields.expenseCategory}
                                disabled={isView}
                            >
                                <option value=''>Expense Category</option>
                                {expensesCategory.sort((a, b) => a - b).map((category, index) => {
                                    return (
                                        <option key={index} value={category.name}>{`${category.name} ${category['g/l code']}`}</option>
                                    )
                                })}
                            </select>
                        </div>
                        <div className='inpcov' style={{ gridColumn: '1 / -1' }}>
                            <div>Items</div>
                            <div className='exp-lines-table'>
                                <div className='exp-lines-header' style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1fr 1fr auto', gap: '8px', fontWeight: 'bold', fontSize: '0.85rem', marginBottom: '6px' }}>
                                    <div>Description</div>
                                    <div>Qty</div>
                                    <div>Unit Price</div>
                                    <div>Amount</div>
                                    <div></div>
                                </div>
                                {(fields.expenseLines || []).map((line, index) => (
                                    <div key={index} className='exp-line-row' style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1fr 1fr auto', gap: '8px', marginBottom: '6px' }}>
                                        <input
                                            className='forminp'
                                            placeholder='Description'
                                            value={line.description}
                                            disabled={isView}
                                            onChange={(e) => updateExpenseLine(index, 'description', e.target.value)}
                                        />
                                        <input
                                            className='forminp'
                                            type='number'
                                            placeholder='Qty'
                                            value={line.quantity}
                                            disabled={isView}
                                            onChange={(e) => updateExpenseLine(index, 'quantity', e.target.value)}
                                        />
                                        <input
                                            className='forminp'
                                            type='number'
                                            placeholder='Unit Price'
                                            value={line.unitPrice}
                                            disabled={isView}
                                            onChange={(e) => updateExpenseLine(index, 'unitPrice', e.target.value)}
                                        />
                                        <input
                                            className='forminp'
                                            value={((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)).toLocaleString()}
                                            disabled
                                        />
                                        {!isView && (fields.expenseLines || []).length > 1 && (
                                            <button type='button' className='edit' onClick={() => removeExpenseLine(index)}>✕</button>
                                        )}
                                    </div>
                                ))}
                                {!isView && (
                                    <button type='button' className='exp-line-add-btn' onClick={addExpenseLine}>+ Add Item</button>
                                )}
                                <div style={{ marginTop: '8px', fontWeight: 'bold' }}>
                                    Items Total: ₦{getExpenseLinesTotal(fields.expenseLines || []).toLocaleString()}
                                    {' '}(must match Expenses Amount below)
                                </div>
                            </div>
                        </div>
                        <div className='inpcov'>
                            <div>Expenses Amount</div>
                            <input
                                className='forminp'
                                name='expensesAmount'
                                type='number'
                                placeholder='Expenses Amount'
                                value={fields.expensesAmount}
                                disabled={isView}
                            />
                        </div>
                        <div className='inpcov' style={{ gridColumn: '1 / -1' }}>
                            <div>Payment Method(s)</div>
                            <div className='exp-lines-table'>
                                {(fields.paymentMethods || []).map((row, index) => (
                                    <div key={index} className='exp-line-row' style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '8px', marginBottom: '6px' }}>
                                        <select
                                            className='forminp'
                                            value={row.payPoint}
                                            disabled={isView}
                                            onChange={(e) => updatePaymentMethodRow(index, 'payPoint', e.target.value)}
                                        >
                                            <option value={''}>Select Expenses Bank</option>
                                            {payPoints.map((payPoint, id) => (
                                                <option key={id} value={payPoint}>{payPoint.toUpperCase()}</option>
                                            ))}
                                        </select>
                                        <input
                                            className='forminp'
                                            type='number'
                                            placeholder='Amount'
                                            value={row.amount}
                                            disabled={isView}
                                            onChange={(e) => updatePaymentMethodRow(index, 'amount', e.target.value)}
                                        />
                                        {!isView && (fields.paymentMethods || []).length > 1 && (
                                            <button type='button' className='edit' onClick={() => removePaymentMethodRow(index)}>✕</button>
                                        )}
                                    </div>
                                ))}
                                {!isView && (
                                    <button type='button' className='exp-line-add-btn' onClick={addPaymentMethodRow}>+ Split Across Another Payment Method</button>
                                )}
                                <div style={{ marginTop: '8px', fontWeight: 'bold' }}>
                                    Payment Methods Total: ₦{getPaymentMethodsTotal(fields.paymentMethods || []).toLocaleString()}
                                    {' '}(must match Expenses Amount above)
                                </div>
                            </div>
                        </div>
                    </div>
                    {(!isView || curApproval) && <div className='expensesbuttom'>
                        <div className='inpcov'>
                            <input
                                className='forminp'
                                name='expensesdate'
                                type='date'
                                placeholder='Expenses Date'
                                value={expensesDate}
                                onChange={(e) => {
                                    setExpensesDate(e.target.value)
                                }}
                            />
                        </div>
                        <div
                            className='expensesbutton'
                            onClick={addExpenses}
                        >{curApproval ? (curApproval.approved ? expensesStatus : (isExpenseApprover ? 'Approve Request' : 'Request Approval')) : (isExpenseApprover ? 'Post Expenses' : 'Request Approval')}</div>
                    </div>}
                    <MdAdd
                        className='add slsadd expenses-detail-add'
                        onClick={() => {
                            setIsView(false)
                            setFields({ ...defaultFields })
                            setCurExpense(null)
                            setCurApproval(null)
                        }}
                    />
                </div>
            </div>
            {showExpenseModal && <AddExpenseAccount
                isOpen={showExpenseModal}
                onClose={() => {
                    setShowExpenseModal(false)
                }}
                expenseCode={expenseCode}
                addExpenseCategory={addExpenseCategory}
                allExpenseAccounts={allExpenseAccounts}
            />}
        </>
    )
}

export default Expenses

const AddExpenseAccount = ({
    isOpen, onClose, expenseCode,
    addExpenseCategory, allExpenseAccounts
}) => {
    const [defaultGLCode, setDefaultGLCode] = useState(Number(expenseCode) + 20)
    const [accountDetails, setAccountDetails] = useState({
        'header-code': expenseCode,
        'sub-header-code': null,
        'g/l code': defaultGLCode,
        'name': '',
        'type': ''
    })

    const subHeaders = allExpenseAccounts.filter((account) => {
        return account['header-type'] === 'sub-header'
    })

    const accountTypes = [
        'Balance Sheet',
        'Income Statement'
    ]

    const subHeaderCode = accountDetails['sub-header-code']
    useEffect(() => {
        if (accountDetails['sub-header-code']) {
            var allCategoryCodes = allExpenseAccounts.filter((account) => {
                return Number(account['sub-header-code']) === Number(accountDetails['sub-header-code'])
            })
            var lastCode = allCategoryCodes[allCategoryCodes.length - 1]?.['g/l code']
            console.log(lastCode)
            if (lastCode) {
                setDefaultGLCode(Number(lastCode) + 10)
                setAccountDetails((accountDetails) => {
                    return { ...accountDetails, 'g/l code': Number(lastCode) + 10 }
                })
            } else {
                setDefaultGLCode(Number(expenseCode) + 20)
            }
        }
        // It sets the value it reads, so listing that value would make it run
        // forever.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subHeaderCode])

    const handleChange = (e) => {
        const { name, value } = e.target
        setAccountDetails(prev => ({
            ...prev,
            [name]: value
        }))
    }

    const handleSubmit = (e) => {
        e.preventDefault()
        // Add logic to save new expense account
        addExpenseCategory(accountDetails)
        onClose()
    }

    if (!isOpen) return null

    return (
        <div className="modal-overlay add-expense">
            <div className="modal-content">
                <div className="modal-header">
                    <h2>Add New Expense Account</h2>
                    <button className="close-btn" onClick={onClose}>&times;</button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label>Sub Header</label>
                        <select
                            name="sub-header-code"
                            value={accountDetails['sub-header-code']}
                            onChange={handleChange}
                            required
                        >
                            <option value="">Select Sub Header</option>
                            {subHeaders.map((header, idx) => (
                                <option key={idx} value={header['g/l code']}>{`${header.name} ${header['g/l code']}`}</option>
                            ))}
                        </select>
                    </div>

                    <div className="form-group">
                        <label>Account Type</label>
                        <select
                            name="type"
                            value={accountDetails.type}
                            onChange={handleChange}
                            required
                        >
                            <option value="">Select Account Type</option>
                            {accountTypes.map((type, idx) => (
                                <option key={idx} value={type}>{type}</option>
                            ))}
                        </select>
                    </div>

                    <div className="form-group">
                        <label>G/L Code</label>
                        <input
                            type="number"
                            name="g/l code"
                            value={accountDetails['g/l code']}
                            onChange={handleChange}
                            placeholder="Enter G/L code"
                            required
                        />
                    </div>

                    <div className="form-group">
                        <label>Account Name</label>
                        <input
                            type="text"
                            name="name"
                            value={accountDetails.name}
                            onChange={handleChange}
                            placeholder="Enter account name"
                            required
                        />
                    </div>

                    <div className="modal-footer">
                        <button type="button" onClick={onClose}>Cancel</button>
                        <button type="submit">Add Account</button>
                    </div>
                </form>
            </div>

            <style jsx>{`
                .modal-overlay add-expense {
                    position: absolute;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    width: 100%;
                    height: 100vh;
                    background-color: rgba(0, 0, 0, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 450000;
                }

                .modal-content {
                    background: white;
                    padding: 20px;
                    border-radius: 8px;
                    width: 90%;
                    max-width: 500px;
                    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
                }

                .modal-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 20px;
                }

                .close-btn {
                    background: none;
                    border: none;
                    font-size: 24px;
                    cursor: pointer;
                    color: #666;
                }

                .form-group {
                    margin-bottom: 15px;
                }

                label {
                    display: block;
                    margin-bottom: 5px;
                    font-weight: 500;
                }

                input, select {
                    width: 100%;
                    padding: 8px 12px;
                    border: 1px solid #ddd;
                    border-radius: 4px;
                    font-size: 14px;
                }

                .modal-footer {
                    margin-top: 20px;
                    display: flex;
                    justify-content: flex-end;
                    gap: 10px;
                }

                button {
                    padding: 8px 16px;
                    border-radius: 4px;
                    border: none;
                    cursor: pointer;
                }

                button[type="submit"] {
                    background-color: #4CAF50;
                    color: white;
                }

                button[type="button"] {
                    background-color: #f1f1f1;
                }
            `}</style>
        </div>
    )
}
