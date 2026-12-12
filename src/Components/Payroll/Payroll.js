import './Payroll.css'

import {useEffect, useState, useRef, useContext, useMemo } from 'react'
import Payee from './Payees/Payees';
import ContextProvider from '../../Resources/ContextProvider'
import generatePDF, { Resolution, Margin } from 'react-to-pdf';
import { withReportAddress } from '../../utils/exportAddress';
import Barcode from 'react-barcode';

const Payroll = () =>{
    const {storePath,
        server, fetchServer,
        getDate, intervalPeriod,
        company, companyRecord, centralCompany,
        monthDays,months, years,
        employees, getEmployees, sales,
        attendance, getAttendance, fileSrc
    } = useContext(ContextProvider)

    const [selectedMonth, setSelectedMonth] = useState('')
    const [selectedYear, setSelectedYear] = useState('')
    const targetRef = useRef(null)
    const [viewSlip, setViewSlip] = useState(false)
    const [viewSlipStatus, setViewSlipStatus] = useState('Save and view pay slip')
    const [viewPayee, setViewPayee] = useState(false)
    const [adjustment, setAdjustment] = useState('')
    const [prevDebt, setPrevDebt] = useState('')
    const [debtDue, setDebtDue] = useState('')
    const [shortages, setShortages] = useState('')
    const [penalties, setPenalties] = useState('')
    const [bonus, setBonus] = useState('')
    const [totalPay, setTotalPay] = useState(0)
    const [curEmployee, setCurEmployee] = useState(null)
    const [curAtt, setCurAtt] = useState(null)
    const [InvoiceNumber, setInvoiceNumber] = useState('')
    const [date, setDate] = useState('')
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
    const eligibleEmployees = useMemo(() => {
        return employees.filter((ftremp) => {
            if (selectedMonth && selectedYear) {
                if (new Date(ftremp.hiredDate).getTime() <= new Date(`${selectedYear}-${months.indexOf(selectedMonth) + 1}-01`).getTime()) {
                    return !ftremp.dismissalDate || new Date(ftremp.dismissalDate).getTime() > new Date(`${selectedYear}-${months.indexOf(selectedMonth)}-${monthDays[months[months.indexOf(selectedMonth) - 1]]}`).getTime()
                }
            } else if (!ftremp.dismissalDate) {
                return ftremp
            }
            return false
        })
        // monthDays is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [employees, months, selectedMonth, selectedYear])

    useEffect(()=>{
        storePath('payroll')  
        document.title = 'Payroll | Enterprise Compute Central'
    },[storePath])

    useEffect(() => {
        if (curEmployee) {
            setMobileDetailOpen(true)
        }
    }, [curEmployee])

    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(()=>{
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        getEmployees(cmp_val)
        const intervalId = setInterval(()=>{
          if (cmp_val){
            getEmployees(cmp_val)
            //getAttendance(cmp_val)
          }
        },intervalPeriod)
        return () => clearInterval(intervalId);
        // getEmployees is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[storedCompany, intervalPeriod])

    useEffect(()=>{
        setInvoiceNumber(getInvoiceNumber())
        // getInvoiceNumber is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[company])

    useEffect(()=>{
        setDate(getDate())
    },[getDate])

    const getInvoiceNumber = () =>{
        const invdate = Date.now()
        return "INV_"+company+invdate
    }

    const options = {
        // default is `save`
        // method: 'open',
        method: 'save',
        // default is Resolution.MEDIUM = 3, which should be enough, higher values
        // increases the image quality but also the size of the PDF, so be careful
        // using values higher than 10 when having multiple pages generated, it
        // might cause the page to crash or hang.
        // resolution: Resolution.HIGH,
        resoluton: Resolution.MEDIUM = 3,
        page: {
           // margin is in MM, default is Margin.NONE = 0
        //    margin: Margin.SMALL,
           margin: Margin.SMALL,
           // default is 'A4'
           format: 'A4',
           // default is 'portrait'
           orientation: 'portrait',
        },
        canvas: {
           // default is 'image/jpeg' for better size performance
           mimeType: 'image/jpeg',
           qualityRatio: 1
        },
        // Customize any value passed to the jsPDF instance and html2canvas
        // function. You probably will not need this and things can break, 
        // so use with caution.
        overrides: {
           // see https://artskydj.github.io/jsPDF/docs/jsPDF.html for more options
           pdf: {
              compress: true
           },
           // see https://html2canvas.hertzen.com/configuration for more options
           canvas: {
              useCORS: true
           }
        },
        filename: curEmployee? (`${curEmployee.firstName} ${curEmployee.otherName} ${curEmployee.lastName} - PaySlip (${curAtt?.month},${curAtt?.year}).pdf`): 'Payslip.pdf'
    };

    const handleViewClick = (e,index,employee)=>{
        setCurEmployee(employee)
    }

    const handlePayeeUpdate = async(payee, attNo, adjustment, bonus, shortages, prevDebt, debtDue, penalties)=>{
        if (viewSlipStatus === 'Save and view pay slip'){
            setViewSlipStatus('Saving hold on ...')
            var payees;
            attendance.forEach((att)=>{
                if(att.no === attNo){
                    payees = att.payees
                }
            })
            var updPayee;
            payees.forEach((pyee)=>{
                if (pyee['Person ID']===payee['Person ID']){
                    updPayee = {...payee,adjustment,bonus,shortages,prevDebt,debtDue,penalties}
                }
            })
            const ftrPayees = payees.filter((py)=>{
                return py['Person ID'] !== payee['Person ID']
            })
            const updPayees = [...ftrPayees, updPayee]
    
            const resps = await fetchServer("POST", {
                database: company,
                collection: "Attendance", 
                prop: [{no: attNo}, {payees: updPayees}]
            }, "updateOneDoc", server)
              
            if (resps.err){
                console.log(resps.mess)
            }else{
                getAttendance(company)
                setViewSlipStatus('Save and view pay slip')
                setViewSlip(true)
            }
        }
    }

    return(
        <>
            <div className={`payroll payroll-page ${mobileDetailOpen ? 'mobile-detail-open' : ''}`}>
                {viewPayee && 
                    <Payee
                        setViewPayee={setViewPayee}
                        selectedMonth={selectedMonth}
                        selectedYear={selectedYear}
                    />
                }
                {viewSlip && <div className='payslip'>
                    <div className='cancelslip'
                        onClick= {()=>{
                            setViewSlip(false)
                            setCurAtt(null)
                            setTotalPay(0)
                            setShortages('')
                            setPrevDebt('')
                            setDebtDue('')
                            setPenalties('')
                            setBonus('')
                        }}
                    >
                        Close
                    </div>
                    <div className='mainslip'>
                        <div className="containers"  ref={targetRef}>
                        <div className="containers">
                        <div className="row">
                            <div >
                                <div className="col-md-12">
                                    <div className="pr-row">
                                       <div className='invhead'>
                                            {centralCompany?.logoUrl && <img src={centralCompany.logoUrl} alt="" className='invlogo' crossOrigin="anonymous" />}
                                            <div className="billfrom">
                                                <h4 className='company' style={{ color: '#325aa8' }}><strong>{companyRecord.name.toUpperCase()}</strong></h4>
                                                <p className='billfromitem' data-report-address>{`Address: ${companyRecord.address}, ${companyRecord.city}, ${companyRecord.state}, ${companyRecord.country}.`}</p>
                                                <p className='billfromitem' data-report-email>{`Email: ${companyRecord.emailid}`}</p>
                                                <p className='billfromitem'>Created Date: <b>{date}</b></p>
                                            </div>
                                       </div>
                                        <div className='billtoview'>
                                            <div className="billto">
                                                {/* Staff photos are private: shown through the file route, not the old Drive address. */}
                                                {(curEmployee.profilePhotoId || curEmployee.profilePhotoUrl) && <img src={fileSrc(curEmployee.profilePhotoId) || curEmployee.profilePhotoUrl} alt='Employee profile' className='payroll-employee-photo' />}
                                                <br />
                                                <p className='billtoitem'><b>{`Employee ID: `}</b>{curEmployee.i_d}</p>
                                                <p className='billtoitem'><b>{`Bank Name: `}</b>{curEmployee.bankName}</p>
                                                <p className='billtoitem'><b>{`Bank Branch: `}</b>{curEmployee.bankBranch}</p>
                                                <p className='billtoitem'><b>{'Account No: '}</b>{curEmployee.accountNo}</p>
                                                <p className='billtoitem'><b>{'Payment Date: '}</b>{`${monthDays[curAtt.month]} ${curAtt.month}, ${curAtt.year}.`}</p>
                                                <p className='billtoitem'><b>{'Date Engaged: '}</b>{curEmployee.hiredDate}</p>

                                            </div>
                                            <div className="billto">
                                                <br />
                                                <p className='billtoitem'><b>{`Name: `}</b>{`${curEmployee.firstName} ${curEmployee.otherName} ${curEmployee.lastName}`}</p>
                                                <p className='billtoitem'><b>{`Address: `}</b>{curEmployee.address}</p>
                                                <p className='billtoitem'><b>{`Phone No: `}</b>{curEmployee.phoneNo}</p>
                                                <p className='billtoitem'><b>{'Date of Birth: '}</b>{curEmployee.dateOfBirth}</p>
                                                <p className='billtoitem'><b>{'Sex: '}</b>{curEmployee.gender}</p>
                                                <p className='billtoitem'><b>{'Department/Position: '}</b>{curEmployee.department+'/'+curEmployee.position}</p>
                                            </div>
                                        </div>
                                    </div>
                                    <br />
                                    <div className="ttlrow">
                                        <div >
                                            <h2 className="col-md-12" style={{ color: '#325aa8' }} >STAFF PAY SLIP</h2>
                                            <div className='invnum'>
                                                <h5 className='col-md-0'> Id: {InvoiceNumber}</h5>
                                                <Barcode value={`4n%${InvoiceNumber}+ut%`} width={1} height={50} displayValue={false} />
                                            </div>
                                        </div>
                                    </div>
                                    <br />
                                    <div>
                                        <table className="pr-table">
                                            <thead>
                                                <tr>
                                                    <th><h5>Expected Work Days: {curEmployee.expectedWorkDays?curEmployee.expectedWorkDays:monthDays[curAtt.month]}</h5></th>
                                                    <th><h5>Actual Work Days: {
                                                        curAtt.payees.length?
                                                        curAtt.payees.map((payee, index) => {
                                                            if(payee['Person ID']===curEmployee.i_d){
                                                                return (
                                                                        <label key={index}>{payee['Total Days']}</label>                                                                    
                                                                )
                                                            }
                                                            return undefined
                                                        }):null
                                                    }</h5></th>
                                                    <th><h5>Absent Days: {
                                                        curAtt.payees.length?
                                                        curAtt.payees.map((payee, index) => {
                                                            if(payee['Person ID']===curEmployee.i_d){
                                                                return (
                                                                        <label key={index}>{Number((curEmployee.expectedWorkDays?curEmployee.expectedWorkDays:monthDays[curAtt.month]))-Number(payee['Total Days'])}</label>
                                                                )
                                                            }
                                                            return undefined
                                                        }):null
                                                    }</h5></th>
                                                </tr>
                                            </thead>
                                        </table>
                                    </div>
                                    <div>
                                        <table className="pr-table">
                                            <thead>
                                                <tr>
                                                    <th><h5>Descriptions</h5></th>
                                                    <th><h5>Deductions</h5></th>
                                                    <th><h5>Gross Earnings</h5></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {
                                                    curAtt.payees.length?
                                                    curAtt.payees.map((payee, index) => {
                                                        if(payee['Person ID']===curEmployee.i_d){
                                                            return (
                                                                <tr key={index} >
                                                                    <td className="col-md-3">
                                                                    <p>
                                                                        <strong>Salary/Wages: </strong>
                                                                    </p>
                                                                    </td>
                                                                    <td className="col-md-3"></td>
                                                                    <td className="col-md-3"><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {Number(totalPay).toLocaleString()} </td>
                                                                </tr>
                                                            )
                                                        }
                                                        return undefined
                                                    }):null
                                                }
                                                <tr>
                                                    <td className="col-md-3">
                                                    <p>
                                                        <strong>Salary Adjustment: </strong>
                                                    </p>
                                                    </td>
                                                    <td className="col-md-3"></td>
                                                    <td className="col-md-3"><i className="fas fa-rupee-sign" area-hidden="true"></i> ₦ {Number(adjustment).toLocaleString()}  </td>
                                                </tr>
                                                <tr>
                                                    <td className="col-md-3">
                                                    <p>
                                                        <strong>Bonuses: </strong>
                                                    </p>
                                                    </td>
                                                    <td className="col-md-3"></td>
                                                    <td className="col-md-3"><i className="fas fa-rupee-sign" area-hidden="true"></i> ₦ {Number(bonus).toLocaleString()}  </td>
                                                </tr>
                                                <tr>
                                                    <td className="text-right">
                                                        
                                                        <p>
                                                            <strong>Previous Debt: </strong>
                                                        </p>
                                                        <p>
                                                            <strong>Debt Due: </strong>
                                                        </p>
                                                        <p>
                                                            <strong>Shortages: </strong>
                                                        </p>
                                                        <p>
                                                            <strong>Penalties: </strong>
                                                        </p>
                                                    </td>
                                                    <td>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {Number(prevDebt).toLocaleString()} </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {Number(debtDue).toLocaleString()} </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {Number(shortages).toLocaleString()}</strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {Number(penalties).toLocaleString()}</strong>
                                                        </p>
                                                    </td>
                                                    <td>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> - </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> - </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> - </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> - </strong>
                                                        </p>
                                                        <p>
                                                            <strong><i className="fas fa-rupee-sign" area-hidden="false"></i> ₦ {(Number(prevDebt)+Number(debtDue) + Number(shortages) + Number(penalties)).toLocaleString()}</strong>
                                                        </p>
                                                    </td>
                                                </tr>
                                                <tr style={{ color: '#F81D2D' }}>
                                                    <td className="text-right"><h4><strong>Net Pay:</strong></h4></td>
                                                    <td className="text-right"><h4><strong></strong></h4></td>
                                                    <td className="text-left"><h4><strong><i className="fas fa-rupee-sign" area-hidden="true"></i> ₦ {Number(parseFloat((Number(totalPay)+Number(adjustment)+Number(bonus))-(Number(prevDebt)+Number(debtDue)+Number(shortages)+Number(penalties))).toFixed(2)).toLocaleString()} </strong></h4></td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                            <div className='signature'>                                
                                <div className='sign'>
                                    <div>(ACCOUNT OFFICER/CASHIER)</div>
                                </div>
                                <div className='sign'>
                                    <div>(MANAGING DIRECTOR)</div>
                                </div>
                            </div>
                            <div className='pr-info'>
                                <div>Customer debt repayment after 24hrs = 20%.</div>
                                <div>Staff debt repayment after a week and must not exceed as graduated below;</div>
                                <div> Manager: ₦6,000</div>
                                <div> Supervisor: ₦5,000</div>
                                <div> HOD: ₦4,000</div>
                                <div> Others: ₦3,000</div>
                            </div>
                        </div>
                    </div>
                </div>
                
                <button 
                    className='invbutton'
                    onClick={
                        () => {
                            withReportAddress(targetRef.current, {}, 'Pay Slip', () => generatePDF(targetRef, options))
                            // setViewSchedule(false)
                            // resetField()
                        }
                    }
                >
                    PRINT SLIP
                </button>
                </div>
                </div>}
                <div className='emplist'>
                <div className='payroll-sidebar-intro'>
                    <div className='payroll-kicker'>Salary Processing</div>
                    <h2 className='payroll-title'>Payroll</h2>
                    <p className='payroll-copy'>
                        Review staff attendance-linked payroll entries and generate pay slips from a calmer, more readable workspace.
                    </p>
                    <div className='payroll-stat-row'>
                        <div className='payroll-stat-card'>
                            <span>Eligible Staff</span>
                            <strong>{eligibleEmployees.length}</strong>
                        </div>
                    </div>
                </div>
                <div className='payeeinpcov'>
                    <div className='inpcov formpad'>
                        <div>Month</div>
                        <select 
                            className='forminp prinp'
                            name='selectedMonth'
                            type='text'
                            placeholder='Select Month'
                            value={selectedMonth}
                            onChange={(e)=>{
                                setSelectedMonth(e.target.value)
                            }}
                        >
                            <option value={''}>Select Month</option>
                            {months.map((month, index)=>{
                                return(
                                    <option key={index} value={month}>
                                        {month}
                                    </option>
                                )
                            })}
                        </select>
                    </div>
                    <div className='inpcov formpad'>
                        <div>Year</div>
                        <select 
                            className='forminp prinp'
                            name='selectedYear'
                            type='text'
                            placeholder='Select Year'
                            value={selectedYear}
                            onChange={(e)=>{
                                setSelectedYear(e.target.value)
                            }}
                        >
                            <option value={''}>Select Year</option>
                            {years.map((year, index)=>{
                                return(
                                    <option key={index} value={year}>
                                        {year}
                                    </option>
                                )
                            })}
                        </select>
                    </div>
                </div>

                <div 
                    className='viewpayeebtn'
                    onClick={()=>{
                        setViewPayee(true)
                    }}
                >VIEW STAFF PAYROLL</div>
                
                {eligibleEmployees.map((employee, index)=>{
                    const {i_d, 
                        firstName, lastName,
                        department, position,
                    } = employee
                    return(
                        <div className={'dept' + (curEmployee?.i_d===i_d?' curview':'')} key={index} i_d={i_d} 
                            onClick={(e)=>{
                                handleViewClick(e,index,employee)
                            }}
                        >
                            <div className='dets'>
                                <div><b>Employee ID: </b>{i_d}</div>
                                <div> <b>Name:</b>{` ${firstName} ${lastName}`}</div>
                                <div className='deptdesc'>{`${department} Department`}</div>
                                <div className='deptdesc'><b>Position:</b>{` ${position}`}</div>
                            </div>
                            {/* <div className='edit' name='edit'>Edit</div> */}
                        </div>
                    )
                  })}
                </div>
                <div className='empview payview'>
                    <button type='button' className='detail-mobile-back' onClick={() => setMobileDetailOpen(false)}>
                        &larr; Back to Payroll
                    </button>
                    <div className='payroll-detail-intro'>
                        <div className='payroll-kicker'>Payroll Workspace</div>
                        <h2 className='payroll-detail-title'>
                            {curEmployee ? `${curEmployee.firstName} ${curEmployee.lastName}` : 'Select a staff record'}
                        </h2>
                        <p className='payroll-copy'>
                            {curEmployee
                                ? 'Adjust deductions or bonuses, then save and generate the pay slip without changing the current payroll logic.'
                                : 'Choose a staff member on the left to inspect their attendance-based payroll entries.'}
                        </p>
                    </div>
                    {curEmployee && <div className='formtitle'>
                        {`${curEmployee.firstName} ${curEmployee.otherName} ${curEmployee.lastName} (${curEmployee.i_d})`}
                    </div>}
                    {curEmployee && <div className='paydesc'>
                        <div><b>Department: </b>{`${curEmployee.department}`}</div>
                        <div><b>Position: </b>{`${curEmployee.position}`}</div>
                    </div>}
                    {curEmployee && 
                        attendance.sort((a,b)=> {return (b.no - a.no)}).map((att,id)=>{                            
                            return <PayAttendance
                                key={id}
                                prevAtt = {(id<attendance.length-1) ? attendance[id+1]: null}
                                att = {att}
                                curAtt={curAtt}
                                sales={sales}
                                setPrevDebt={setPrevDebt}
                                setDebtDue={setDebtDue}
                                setShortages={setShortages}
                                setPenalties={setPenalties}
                                setBonus={setBonus}
                                setAdjustment={setAdjustment}
                                curEmployee={curEmployee}
                                setViewSlip={setViewSlip}
                                setCurAtt={setCurAtt}
                                setTotalPay={setTotalPay}
                                handlePayeeUpdate={handlePayeeUpdate}
                                monthDays={monthDays}
                                viewSlipStatus={viewSlipStatus}
                                months={months}
                            />
                        })
                    }
                </div>
            </div>
        </>
    )
}

export default Payroll

const PayAttendance = ({att, prevAtt, curAtt, setPrevDebt, setDebtDue, setShortages, sales,
    setPenalties, setBonus, setAdjustment, curEmployee, setViewSlip, setCurAtt,
    setTotalPay, handlePayeeUpdate, monthDays, viewSlipStatus, months
})=>{
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const [subPrevDebt, setSubPrevDebt] = useState('')
    const [subDebtDue, setSubDebtDue] = useState('')
    const [subShortages, setSubShortages] = useState('')
    const [subPenalties, setSubPenalties] = useState('')
    const [subBonus, setSubBonus] = useState('')
    const [subAdjustment, setSubAdjustment] = useState('')
    // Unrecovered inventory-reconciliation shortage charges for this employee
    // (Post Shortage on the reconciliation page debits their receivable, but
    // the deduction still has to actually be included in a payroll run to
    // clear it, see accounting.js's attendance posting, which already nets
    // `payee.shortages` against this same receivable). Purely informational
    // + an explicit "Apply" action, never auto-added, unlike the sales
    // shortage below, so it never silently overwrites a manual edit.
    const [outstandingInventoryShortage, setOutstandingInventoryShortage] = useState(0)
    const [appliedInventoryShortage, setAppliedInventoryShortage] = useState(0)
    const {payees} = att

    useEffect(() => {
        let cancelled = false
        setAppliedInventoryShortage(0)
        const loadOutstandingShortage = async () => {
            const response = await fetchServer('POST', {}, 'inventoryReconciliation/getOutstandingShortage', server)
            if (cancelled || response?.err) return
            setOutstandingInventoryShortage(Number(response?.outstandingByEmployee?.[curEmployee.i_d]) || 0)
        }
        loadOutstandingShortage()
        return () => { cancelled = true }
    }, [curEmployee.i_d, fetchServer, server])

    const [applyingShortage, setApplyingShortage] = useState(false)
    const applyOutstandingShortage = async () => {
        if (!outstandingInventoryShortage || applyingShortage) return
        setApplyingShortage(true)
        // Marked recovered immediately on Apply rather than after the payroll
        // batch actually posts (that save is a fire-and-forget click handler
        // below with no reliable success callback to hook into), the
        // acceptable tradeoff for a minimal settlement surface: if this
        // payslip is never actually saved, re-open the reconciliation to
        // re-charge, which is rare.
        // The deduction is added only once the server has settled it. Adding
        // it first hid a refusal, and the same shortage was offered again.
        const response = await fetchServer('POST', { employee_id: curEmployee.i_d, amountRecovered: outstandingInventoryShortage, recoveryPoint: 'employee' }, 'inventoryReconciliation/postShortageRecovery', server)
        setApplyingShortage(false)
        if (response?.err || !response?.ok) {
            setAlertState('error')
            setAlert(response?.mess || 'The shortage was not applied. Please try again.')
            setAlertTimeout(5000)
            return
        }
        setSubShortages((prev) => (Number(prev || 0) + outstandingInventoryShortage).toFixed(2))
        setAppliedInventoryShortage(outstandingInventoryShortage)
        setOutstandingInventoryShortage(0)
    }
    useEffect(()=>{
      setSubPrevDebt('')
      setSubDebtDue('')
      setSubShortages('')
      setSubPenalties('')
      setSubBonus('')
      setSubAdjustment('')
      const {payees} = att
      payees.forEach((payee)=>{
        if (payee['Person ID']===curEmployee.i_d){
            if(payee.prevDebt){
                setSubPrevDebt(payee.prevDebt)
            }
            if(payee.debtDue){
                setSubDebtDue(payee.debtDue)
            }
            if(payee.shortages){
                setSubShortages(payee.shortages)
            }
            if(payee.penalties){
                setSubPenalties(payee.penalties)
            }
            if(payee.bonus){
                setSubBonus(payee.bonus)
            }
            if(payee.adjustment){
                setSubAdjustment(payee.adjustment)
            }
        }
        
      })
      
    },[att,curEmployee])
    useEffect(()=>{
        let empDebtAmount = ""
        curEmployee.employeeDebtList?.forEach((empDebt)=>{
            if (att.month === months[new Date(empDebt.postingDate).getMonth()] && String(att.year) === String(new Date(empDebt.postingDate).getFullYear())){
                console.log(String(att.year), String(new Date(empDebt.postingDate).getFullYear()), empDebt.debtAmount, empDebt.debtRecovered)
                empDebtAmount = Number(empDebtAmount) + Number(empDebt.debtAmount) - Number(empDebt.debtRecovered || 0)
            }
        })
        var saleDebt = ''
        var saleShortage = ''
        sales.forEach((sale)=>{
            sale.record.forEach((record)=>{
                if (record.employeeId === curEmployee.i_d){
                    if (att.month === months[new Date(sale.postingDate).getMonth()] && String(att.year) === String(new Date(sale.postingDate).getFullYear())){
                        var thisDebt = Number(record.debt) - Number(record.debtRecovered || 0)
                        saleDebt = Number(saleDebt) + Number(thisDebt>0?thisDebt:0) 
                        saleShortage = Number(saleShortage)+Number(record.shortage) + (Number(thisDebt) < 0 ? thisDebt : 0)                        
                    }
                }
            })
        })
        if ((Number(saleDebt)+Number(empDebtAmount))>0){
            setSubDebtDue(Number(saleDebt)+Number(empDebtAmount))
        }else{
            setSubDebtDue('')
        }
        if (saleShortage){
            setSubShortages(saleShortage)
        }
        
        var totalPrevDebt = 0
        if (prevAtt!==null){
            const {payees} = prevAtt
            payees?.forEach((payee)=>{
                if (payee['Person ID']===curEmployee.i_d){
                    const {prevDebt, debtDue, shortages, penalties, bonus, adjustment}  = payee
                    const expectedWorkDays = Number(curEmployee.expectedWorkDays?curEmployee.expectedWorkDays:monthDays[prevAtt.month])
                    const totalPay = parseFloat((curEmployee.salary/expectedWorkDays)*payee['Total Days']).toFixed(2)
                    totalPrevDebt = totalPay
                    if(prevDebt){
                        totalPrevDebt = Number(totalPrevDebt) - Number(prevDebt)
                    }
                    if(debtDue){
                        totalPrevDebt = Number(totalPrevDebt) - Number(debtDue)
                    }
                    if(shortages){
                        totalPrevDebt = Number(totalPrevDebt) - Number(shortages)
                    }
                    if(penalties){
                        totalPrevDebt = Number(totalPrevDebt) - Number(penalties)
                    }
                    if(bonus){
                        totalPrevDebt = Number(totalPrevDebt) + Number(bonus)
                    }
                    if(adjustment){
                        totalPrevDebt = Number(totalPrevDebt) + Number(adjustment)
                    }
                }
            })
        }
        if (totalPrevDebt < 0){
            setSubPrevDebt(Math.abs(totalPrevDebt))            
        }
        
      // monthDays, months are remade on every render, so listing them would rerun
      // this each render. The listed values are the real triggers.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },[att, prevAtt, curEmployee, sales])
    
    return (
        <>
            <div className='pyrl'>
                <div><b>Attendance No: </b>{`${att.no} for ${att.month}, ${att.year}.`}</div>
                <div className='calatr'>
                    {payees.map((payee, id1)=>{

                        if (payee['Person ID']===curEmployee.i_d){
                            const expectedWorkDays = Number(curEmployee.expectedWorkDays?curEmployee.expectedWorkDays:monthDays[att.month])
                            const totalPay = Number(parseFloat((curEmployee.salary/expectedWorkDays)*payee['Total Days']).toFixed(2)).toLocaleString()
                            return <div key={id1}>
                                <div><b>Total Days Worked:{'->'}</b> {`(${payee['Total Days']})`}</div>
                                <div><b>Total Hours Worked:{'->'}</b> {`(${payee['Total Hours']})`}</div>
                                <div><b>Total Pay (Naira):{'->'}</b> {`(${totalPay})`}</div>
                            </div>
                        }else{
                            <div>
                                Employee Not Present in This Attendance
                            </div>
                        }
                        return undefined
                    })}
                </div>
                <div className='deptetr'>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Salary Adjustment</label>
                        <input 
                            className='forminp prinp'
                            name='adjustment'
                            type='number'
                            placeholder='Adjustment'
                            value={subAdjustment}
                            onChange={(e)=>{
                                setSubAdjustment(e.target.value)
                            }}
                        />
                    </div>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Bonus</label>
                        <input 
                            className='forminp prinp'
                            name='bonus'
                            type='number'
                            placeholder='Bonus'
                            value={subBonus}
                            onChange={(e)=>{
                                setSubBonus(e.target.value)
                            }}
                        />
                    </div>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Previous Debt</label>
                        <input 
                            className='forminp prinp'
                            name={curEmployee.i_d}
                            type='number'
                            placeholder='Previous Debt'
                            value={subPrevDebt}
                            disabled={true}
                            onChange={(e)=>{
                                setSubPrevDebt(e.target.value)
                            }}
                        />
                    </div>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Debt Due</label>
                        <input 
                            className='forminp prinp'
                            name={curEmployee.i_d}
                            type='number'
                            placeholder='Debt Due'
                            value={subDebtDue}
                            disabled={true}
                            onChange={(e)=>{
                                setSubDebtDue(e.target.value)
                            }}
                        />
                    </div>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Shortages</label>
                        <input
                            className='forminp prinp'
                            name='shortages'
                            type='number'
                            placeholder='Shortages'
                            value={subShortages}
                            // disabled={true}
                            onChange={(e)=>{
                                setSubShortages(e.target.value)
                            }}
                        />
                        {outstandingInventoryShortage > 0 && (
                            <div className='ddclbl' style={{ marginTop: 4, cursor: 'pointer', color: '#F81D2D' }} onClick={applyOutstandingShortage}>
                                Outstanding inventory shortage: ₦{outstandingInventoryShortage.toLocaleString()} (click to apply)
                            </div>
                        )}
                        {appliedInventoryShortage > 0 && (
                            <div className='ddclbl' style={{ marginTop: 4 }}>
                                ₦{appliedInventoryShortage.toLocaleString()} applied from reconciliation
                            </div>
                        )}
                    </div>
                    <div className='inpcov formpad'>
                        <label className='ddclbl'>Penalties</label>
                        <input 
                            className='forminp prinp'
                            name='penalties'
                            type='number'
                            placeholder='Penalties Fine'
                            value={subPenalties}
                            onChange={(e)=>{
                                setSubPenalties(e.target.value)
                            }}
                        />
                    </div>
                    
                </div>
                <div className='viewslip'
                    onClick={()=>{
                        setCurAtt(att)
                        setAdjustment(subAdjustment?subAdjustment:'')
                        setBonus(subBonus?subBonus:'')
                        setPrevDebt(subPrevDebt?subPrevDebt:'')
                        setDebtDue(subDebtDue?subDebtDue:'')
                        setPenalties(subPenalties?subPenalties:'')
                        setShortages(subShortages?subShortages:'')
                        const {payees} = att
                        payees.forEach(payee => {
                            if (payee['Person ID']===curEmployee.i_d){
                                const expectedWorkDays = Number(curEmployee.expectedWorkDays?curEmployee.expectedWorkDays:monthDays[att.month])
                                const totalPay = parseFloat((curEmployee.salary/expectedWorkDays)*payee['Total Days']).toFixed(2)
                                setTotalPay(totalPay)
                                if (payee.adjustment === subAdjustment && payee.bonus === subBonus && 
                                    payee.shortages === subShortages && payee.penalties === subPenalties && 
                                    payee.debtDue===subDebtDue && payee.prevDebt===subPrevDebt
                                ){
                                    setViewSlip(true)                                
                                }else{
                                    handlePayeeUpdate(payee, att.no, subAdjustment, subBonus, subShortages, subPrevDebt, subDebtDue, subPenalties)
                                                                
                                }
                            }
                        })
                    }}
                >{(att.no===curAtt?.no) ? viewSlipStatus : 'Save and view pay slip'}</div>
            </div>
        </>
    )
}
