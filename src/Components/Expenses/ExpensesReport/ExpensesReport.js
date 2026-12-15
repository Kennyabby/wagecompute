import '../../Shared/receiptSheet.css'
import './ExpensesReport.css'
import {useContext, useRef, useEffect} from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';
import { approvedOn, personName } from '../expenseFields';

const ExpensesReport = ({
    reportExpense,
    fromDate,
    toDate,
    setShowReport,
})=>{
    const departments = ['Admin']
    const targetRef = useRef(null)
    const {getDate,
        companyRecord, centralCompany,
        employees,
    } = useContext(ContextProvider)
   

    useEffect(()=>{
        
     },[reportExpense])
    
    const calculateExpenseAmount =(dept)=>{
        var reportDeptAmount = 0
        reportExpense.forEach((exp)=>{
            if (exp.expensesDepartment===dept){
                reportDeptAmount += Number(exp.expensesAmount)
            }                                       
        })
        return reportDeptAmount
    }

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.1,
            filename:     `EXPENSES REPORT - FROM ${getDate(fromDate)} TO ${getDate(toDate)}.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Expenses Report', () => html2pdf().set(options).from(element).save());
    };
    return(
        <>
            {<div className='payslip'>
                    <div className='cancelslip'
                        onClick= {()=>{
                            setShowReport(false)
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
                                                <p className='billfrompayee' data-report-address style={{ display: 'none' }} />
                                                <p className='billfrompayee'>{`EXPENSES REPORT FROM `}<b>{`${getDate(fromDate)}`}</b>{` TO `}<b>{`${getDate(toDate)}`}</b></p>                                                                                   
                                                <p className='billfrompayee'>Created Date: <b>{getDate()}</b></p>
                                            </div>
                                       </div>
                                    </div>
                                    <div className='tablecover'>
                                        {departments.map((department)=>{
                                            const totalPurchaseAmount = reportExpense?calculateExpenseAmount(department):0
                                            const categories = []
                                            reportExpense.forEach((exp)=>{
                                                if (exp.expensesDepartment===department){
                                                    if (!categories.includes(String(exp.expenseCategory || '').toUpperCase())){
                                                        categories.push(String(exp.expenseCategory || '').toUpperCase())
                                                    }
                                                }                                       
                                            })
                                            return (
                                                <div className='purtablecv'>
                                                    <div>{`${department.toUpperCase()} EXPENSES REPORT`}</div>
                                                    <table className="table payeetable">   
                                                        <thead>
                                                            <tr>
                                                                <th><h8 className='theader'>EXPENSE DATE</h8></th>
                                                                <th><h8 className='theader'>APPROVED</h8></th>
                                                                <th><h8 className='theader'>HANDLER</h8></th>
                                                                <th><h8 className='theader'>VENDOR</h8></th>
                                                                <th><h8 className='theader'>CATEGORY</h8></th>
                                                                <th><h8 className='theader'>DESCRIPTION</h8></th>
                                                                <th><h8 className='theader'>AMOUNT</h8></th>
                                                                
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {categories.map((cat)=>{
                                                                const totalCatAmount = reportExpense?reportExpense.filter(exp=>String(exp.expenseCategory || '').toUpperCase()===cat && exp.expensesDepartment===department).reduce((acc, exp)=> acc + Number(exp.expensesAmount), 0):0                                                                
                                                                // console.log(cat, totalCatAmount)
                                                                return(
                                                                    <>
                                                                        {reportExpense?.sort((a,b)=>{
                                                                            return a.postingDate - b.postingDate
                                                                        }).map((exp)=>{
                                                                            if (exp.expensesDepartment === department && String(exp.expenseCategory || '').toUpperCase()===cat){
                                                                                return(
                                                                                    <tr>
                                                                                        <td><h8 className='ttrow'>{getDate(exp.postingDate)}</h8></td>
                                                                                        <td><h8 className='ttrow'>{approvedOn(exp) ? getDate(approvedOn(exp)) : '-'}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{exp.expensesHandler ? personName(employees, exp.expensesHandler) : 'Attendance'}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{exp.expensesVendor}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{String(exp.expenseCategory || '').toUpperCase()}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow exp-dets'>{String(exp.expensesDescription || '').toUpperCase()}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{'₦'+Number(exp.expensesAmount).toLocaleString()}</h8></td>                                                        
                                                                                    </tr>
                                                                                )                                                                                                                
                                                                            }
                                                                            return undefined
                                                                        })}       
                                                                        <tr>
                                                                            <td className='ttrow'>{`${cat} SUB-TOTAL`}</td>
                                                                            <td className='ttrow'></td>                                                        
                                                                            <td className='ttrow'></td>                                                        
                                                                            <td className='ttrow'></td>                                                        
                                                                            <td className='ttrow'></td>                                                        
                                                                            <td className='ttrow'></td>                                                        
                                                                            <td className='ttrow'>{'₦'+totalCatAmount.toLocaleString()}</td>                                                      
                                                                        </tr>                                                                                                                                             
                                                                    </>
                                                                )
                                                            })}
                                                            <tr>
                                                                <td className='ttrow'>TOTAL</td>
                                                                <td className='ttrow'></td>                                                        
                                                                <td className='ttrow'></td>                                                        
                                                                <td className='ttrow'></td>                                                        
                                                                <td className='ttrow'></td>                                                        
                                                                <td className='ttrow'></td>                                                        
                                                                <td className='ttrow'>{'₦'+totalPurchaseAmount.toLocaleString()}</td>                                                      
                                                            </tr>                                                                                                
                                                        </tbody>
                                                    </table>                                        
                                                </div>
                                            )
                                        })}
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

export default ExpensesReport