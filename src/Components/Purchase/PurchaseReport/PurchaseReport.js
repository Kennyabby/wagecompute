import '../../Shared/receiptSheet.css'
import './PurchaseReport.css'
import {useContext, useRef, useEffect} from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';
import { orderedOn, receivedOn } from '../purchaseFields'

const PurchaseReport = ({
    reportPurchases,
    fromDate,
    toDate,
    setShowReport,
})=>{
    // Bar and Kitchen first, as restaurants have always had it, then whatever
    // other departments the purchases name. They used to be the only two, so a
    // shop's report printed empty.
    const named = [...new Set((reportPurchases || []).map((pur) => pur.purchaseDepartment).filter(Boolean))]
    const departments = named.length && !named.some((name) => ['Bar', 'Kitchen'].includes(name))
        ? named.sort()
        : ['Bar', 'Kitchen', ...named.filter((name) => !['Bar', 'Kitchen'].includes(name)).sort()]
    const targetRef = useRef(null)
    const {getDate,
        companyRecord, centralCompany,
    } = useContext(ContextProvider)
   

    useEffect(()=>{
        
     },[reportPurchases])
    
    const calculatePurchaseAmount =(dept)=>{
        var reportDeptAmount = 0
        reportPurchases.forEach((pur)=>{
            if (pur.purchaseDepartment===dept){
                reportDeptAmount += Number(pur.purchaseAmount)
            }                                       
        })
        return reportDeptAmount
    }

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.1,
            filename:     `PURCHASE REPORT - FROM ${getDate(fromDate)} TO ${getDate(toDate)}.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Purchase Report', () => html2pdf().set(options).from(element).save());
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
                                                <p className='billfrompayee'>{`PURCHASE FROM `}<b>{`${getDate(fromDate)}`}</b>{` TO `}<b>{`${getDate(toDate)}`}</b></p>                                                                                   
                                                <p className='billfrompayee'>Created Date: <b>{getDate()}</b></p>
                                            </div>
                                       </div>
                                    </div>
                                    <div className='tablecover'>
                                        {departments.map((department)=>{
                                            const totalPurchaseAmont = reportPurchases?calculatePurchaseAmount(department):0
                                            const categories = []
                                            reportPurchases.forEach((pur)=>{
                                                if (pur.purchaseDepartment===department){
                                                    if (!categories.includes(pur.itemCategory.toUpperCase())){
                                                        categories.push(pur.itemCategory.toUpperCase())
                                                    }
                                                }                                       
                                            })
                                            // console.log(department, categories)
                                            return (
                                                <div className='purtablecv'>
                                                    <div>{`${department.toUpperCase()} - DIRECT COST REPORT`}</div>
                                                    <table className="table payeetable">   
                                                        <thead>
                                                            <tr>
                                                                <th><h8 className='theader'>ORDERED</h8></th>
                                                                <th><h8 className='theader'>RECEIVED</h8></th>
                                                                <th><h8 className='theader'>SUPPLIERS</h8></th>
                                                                <th><h8 className='theader'>DETAIL OF ITEMS</h8></th>
                                                                <th><h8 className='theader'>AMOUNT</h8></th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {categories.map((cat)=>{
                                                                const totalCatAmount = reportPurchases?reportPurchases.filter(pur=>pur.itemCategory.toUpperCase()===cat && pur.purchaseDepartment===department).reduce((acc, pur)=> acc + Number(pur.purchaseAmount), 0):0                                                                
                                                                // console.log(cat, totalCatAmount)
                                                                return(
                                                                    <>
                                                                        {reportPurchases?.map((pur)=>{
                                                                            if (pur.purchaseDepartment === department && pur.itemCategory.toUpperCase() === cat){
                                                                                return(
                                                                                    <tr>
                                                                                        <td><h8 className='ttrow'>{getDate(orderedOn(pur))}</h8></td>
                                                                                        <td><h8 className='ttrow'>{receivedOn(pur) ? getDate(receivedOn(pur)) : 'NOT YET'}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{pur.purchaseVendor}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{pur.itemCategory.toUpperCase()}</h8></td>                                                        
                                                                                        <td><h8 className='ttrow'>{'₦'+Number(pur.purchaseAmount).toLocaleString()}</h8></td>                                                        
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
                                                                <td className='ttrow'>{'₦'+totalPurchaseAmont.toLocaleString()}</td>                                                      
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

export default PurchaseReport