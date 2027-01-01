import '../../Shared/receiptSheet.css'
import './DebtReport.css'
import {useContext, useRef} from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';

const DebtReport = ({
    reportDebts, multiple,
    recoveryMonth,
    recoveryYear,
    setShowDebtReport,
    recoveryEmployeeId
})=>{
    
    const targetRef = useRef(null)

    const {companyRecord, centralCompany,
        employees
    } = useContext(ContextProvider)
   

    
    

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.1,
            filename:     `DEBT REPORT - ${recoveryMonth}, ${recoveryYear}.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Debt Report', () => html2pdf().set(options).from(element).save());
    };
    return(
        <>
            {<div className='payslip'>
                    <div className='cancelslip'
                        onClick= {()=>{
                            setShowDebtReport(false)
                        }}
                    >
                        Close
                    </div>
                    <div className='mainslip'>
                        <div className="paper-sheet" ref={targetRef}>
                        <div className="">
                        <div className="row payeerow">
                            <div>
                                <div className="">
                                    <div className="row payeerow">
                                       <div className='invhead'>
                                            <div className="billfrom">
                                                {centralCompany?.logoUrl && <img src={centralCompany.logoUrl} alt="" className="payee-report-logo" crossOrigin="anonymous" />}
                                                <h4 className='payeecompany'><strong>{companyRecord.name.toUpperCase()}</strong></h4>
                                                <p className='billfrompayee' data-report-address>{`Address: ${companyRecord.address}, ${companyRecord.city}, ${companyRecord.state}, ${companyRecord.country}.`}</p>
                                                <p className='billfrompayee' data-report-email>{`Email: ${companyRecord.emailid}`}</p>
                                                {/* <p className='billfrompayee'>{`SALES FROM `}<b>{`${getDate(fromDate)}`}</b>{` TO `}<b>{`${getDate(toDate)}`}</b></p> */}
                                                <p className='billfrompayee'><b>{'DEBT AND RECOVERY REPORT FOR THE MONTH - ' + recoveryMonth + ', ' + String(recoveryYear)}</b></p>
                                            </div>
                                       </div>
                                    </div>
                                    <div className='tablecover'>
                                        {!multiple && employees.map((emp)=>{
                                            if (emp.i_d===recoveryEmployeeId){
                                                return(
                                                    <div>{`(${emp.i_d}) ${emp.firstName} ${emp.lastName}`}</div>                                                        
                                                )                                                                                                                
                                            }
                                            return undefined
                                        })} 
                                        <table className="table payeetable">   
                                            <thead>
                                                {multiple ? <tr>
                                                    <th><h8 className='theader'>EMPLOYEES</h8></th>
                                                    <th><h8 className='theader'>TOTAL DEBT</h8></th>
                                                    <th><h8 className='theader'>TOTAL DEBT RECOVERED</h8></th>                                                    
                                                    <th><h8 className='theader'>OUTSTANDING DEBT</h8></th>
                                                </tr>:
                                                
                                                <tr>
                                                    <th><h8 className='theader'>POSTING DATE</h8></th>
                                                    <th><h8 className='theader'>TRANFERED FROM</h8></th>
                                                    <th><h8 className='theader'>DEBT</h8></th>                                                    
                                                    <th><h8 className='theader'>RECOVERED</h8></th>
                                                    <th><h8 className='theader'>OUTSTANDING DEBT</h8></th>
                                                </tr>}
                                            </thead>
                                            <tbody>
                                                {multiple ? reportDebts?.map((debtReport, index)=>{
                                                    return <tr key={index}>
                                                        {employees.map((emp)=>{
                                                            if (emp.i_d===debtReport.i_d){
                                                                return(
                                                                    <td className='ttrow'>{emp.firstName}</td>                                                        
                                                                )                                                                                                                
                                                            }
                                                            return undefined
                                                        })} 
                                                        <td className='ttrow'>{'₦'+debtReport.totalDebt.toLocaleString()}</td>
                                                        <td className='ttrow'>{'₦'+debtReport.totalDebtRecovered.toLocaleString()}</td>
                                                        <td className='ttrow'>{'₦'+debtReport.totalOutstanding.toLocaleString()}</td>
                                                    </tr>
                                                }) : 
                                                reportDebts?.map((debtReport, index)=>{
                                                    return <tr key={index}>
                                                        <td className='ttrow'>{debtReport.postingDate}</td>
                                                        {debtReport.transferedFrom !== 'Sales Debt' ? employees.map((emp)=>{
                                                            if (emp.i_d===debtReport.transferedFrom){
                                                                return(
                                                                    <td className='ttrow'>{emp.firstName}</td>                                                        
                                                                )                                                                                                                
                                                            }
                                                            return undefined
                                                        }):
                                                        <td className='ttrow'>{debtReport.transferedFrom}{debtReport.note ? `. Note: ${debtReport.note}` : ''}</td>
                                                        }                                                        
                                                        <td className='ttrow'>{'₦'+debtReport.debt.toLocaleString()}</td>
                                                        <td className='ttrow'>{'₦'+(debtReport.debtRecovered || 0).toLocaleString()}</td>
                                                        <td className='ttrow'>{'₦'+debtReport.debtOutstanding.toLocaleString()}</td>
                                                    </tr>
                                                })}                                                                                                                                                
                                            </tbody>
                                            {multiple ? <tfoot>
                                                <tr>
                                                    <th className='theader'>TOTAL</th>
                                                    {[''].map((args, id)=>{
                                                        var sumTotalDebt = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalDebt += debtReport.totalDebt
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalDebt.toLocaleString()}</th>
                                                    })}                                                                                        
                                                    {[''].map((args, id)=>{
                                                        var sumTotalDebtRecovered = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalDebtRecovered += debtReport.totalDebtRecovered
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalDebtRecovered.toLocaleString()}</th>
                                                    })}                                                                                        
                                                    {[''].map((args, id)=>{
                                                        var sumTotalOutstanding = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalOutstanding += debtReport.totalOutstanding
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalOutstanding.toLocaleString()}</th>
                                                    })}                                                                                        
                                                </tr>
                                            </tfoot> : 
                                            <tfoot>
                                                <tr>
                                                    <th className='theader'>TOTAL</th>                                                                                        
                                                    <th></th>                                                                                        
                                                    {[''].map((args, id)=>{
                                                        var sumTotalDebt = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalDebt += debtReport.debt
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalDebt.toLocaleString()}</th>
                                                    })}
                                                    {[''].map((args, id)=>{
                                                        var sumTotalDebtRecovered = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalDebtRecovered += (debtReport.debtRecovered || 0)
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalDebtRecovered.toLocaleString()}</th>
                                                    })}                                                                                        
                                                    {[''].map((args, id)=>{
                                                        var sumTotalOutstanding = 0
                                                        reportDebts?.forEach((debtReport)=>{
                                                            sumTotalOutstanding += debtReport.debtOutstanding
                                                        })
                                                        return <th className='theader' key={id}>{'₦'+sumTotalOutstanding.toLocaleString()}</th>
                                                    })}       
                                                </tr>
                                            </tfoot>
                                            }
                                        </table>                                        
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <button 
                    className='invbutton'
                    onClick={
                        () => {
                            // generatePDF(targetRef, options)
                            printToPDF()
                            // setViewSchedule(false)
                            // resetField()
                        }
                    }
                >
                    Download report as PDF
                </button>
              </div>
            </div>}
        </>
    )
}

export default DebtReport