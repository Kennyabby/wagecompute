import '../../Shared/receiptSheet.css'
import './RentalReceipt.css'
import {useContext, useRef} from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';

const RentalReceipt = ({
    rentalSale,    
    month,
    setShowReceipt,
})=>{
    const targetRef = useRef(null)
    const {getDate,
        companyRecord, centralCompany,
    } = useContext(ContextProvider)
   
   
    

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.1,
            filename:     `${rentalSale.rentalSpace.toUpperCase()} RENTAL RECEIPT - FOR ${rentalSale.paymentMonth}.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Rental Receipt', () => html2pdf().set(options).from(element).save());
    };
    return(
        <>
            {<div className='payslip'>
                    <div className='cancelslip'
                        onClick= {()=>{
                            setShowReceipt(false)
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
                                                <p className='billfromitem' data-report-address>{`Address: ${companyRecord.address}, ${companyRecord.city}, ${companyRecord.state}, ${companyRecord.country}.`}</p>
                                                <p className='billfromitem' data-report-contact data-contact-phone='+234 906 4648 510' data-contact-email={companyRecord.emailid}>{`Phone: +234 906 4648 510, Email: ${companyRecord.emailid}`}</p>
                                                <p className='billfromitem'><b>{`RENTAL RECEIPT FOR THE MONTH OF ${rentalSale.paymentMonth}`}</b></p>
                                                <p className='billfromitem'>Created Date: <b>{getDate()}</b></p>
                                            </div>
                                       </div>
                                    </div>                                
                                </div>
                            </div>
                        </div>
                        <div className='rcpt-body'>
                            <div className='rcpt-row'>
                                <div className='rcpt-row-item'><b>MONTH:</b> <span>{` ${month}`}</span></div>
                                <div className='rcpt-row-item'><b>DATE:</b> <span>{` ${rentalSale.paymentDate}`}</span></div>
                            </div>
                            <div className='rcpt-row-item'><b>RECEIVED FROM:</b> <span>{` ${rentalSale.receivedFrom}`}</span></div>
                            <div className='rcpt-row-item'><b>AMOUNT PAID:</b> <span>{` ${rentalSale.paymentAmount}`}</span></div>
                            <div className='rcpt-row-item'><b>BEING PAYMENT FOR:</b> <span>{ `${rentalSale.rentalSpace.toUpperCase()}`}</span></div>
                            <div className='rcpt-row-item'><b>FOR THE MONTH OF:</b> <span>{` ${rentalSale.paymentMonth}`}</span></div>
                            <div className='rcpt-row rcpt-border'>
                                <div>
                                    <div className='rcpt-row-hgt'>OLD BALANCE</div>
                                    <div>{`${rentalSale.rentalDebt}`}</div>
                                </div>
                                <div>
                                    <div className='rcpt-row-hgt'>TOTAL AMOUNT</div>
                                    <div>{`${Number(rentalSale.rentalDebt)+Number(rentalSale.rentalAmount)}`}</div>
                                </div>
                                <div>
                                    <div className='rcpt-row-hgt'>AMOUNT PAID</div>
                                    <div>{`${rentalSale.paymentAmount}`}</div>
                                </div>
                                <div>
                                    <div className='rcpt-row-hgt'>BALANCE REMAINING</div>
                                    <div>{`${rentalSale.balanceRemaining}`}</div>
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
                    Download receipt as PDF
                </button>
              </div>
            </div>}
        </>
    )
}

export default RentalReceipt