import '../../Shared/receiptSheet.css'
import './AccommodationReport.css'
import {useContext, useRef} from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';

const AccommodationReceipt = ({
    curAccommodation,    
    setShowReceipt,
})=>{
    const targetRef = useRef(null)
    const {getDate,
        companyRecord, centralCompany,
        customers,
    } = useContext(ContextProvider)
   
    const {customerId, createdAt, arrivalDate, departureDate, arrivalTime, departureTime,
        accommodationAmount, postingDate, roomNo
    } = curAccommodation
    const {fullName, address, email, phoneNo, stateOfOrigin, localGovernmentArea,
    } = customers?.filter((customer)=>{
        if (customer.i_d === customerId){
            return customer
        }
        return false
    })[0]

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.2,
            filename:     `ACCOMMODATION RECEIPT ${createdAt} - FOR CUSTOMER ${fullName.toUpperCase()}.pdf`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Accommodation Receipt', () => html2pdf().set(options).from(element).save());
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
                                            </div>
                                       </div>
                                    </div>                                
                                </div>
                            </div>
                        </div>
                        <div className='rcpt-body'>
                            <div className='rcpt-ttl'>
                                <span>GUEST REGISTRATION FORMS</span>
                                <span>{`ROOM NO: ${roomNo}`}</span>
                            </div>
                            <div className='rcpt-dtl'>
                                <div className='rcpt-field'><b>FULL NAMES: </b>{fullName.toUpperCase()}</div>
                                <div className='rcpt-field'><b>ADDRESS: </b>{address.toUpperCase()}</div>
                                <div className='rcpt-field'><b>EMAIL: </b>{email}</div>
                                <div className='rcpt-field'><b>PHONE NO: </b>{phoneNo}</div>
                                <div className='rcpt-field'><b>STATE OF ORIGIN: </b>{stateOfOrigin.toUpperCase()}</div>
                                <div className='rcpt-field'><b>L.G.A.: </b>{localGovernmentArea.toUpperCase()}</div>
                                <div className='rcpt-field'><b>ARRIVAL DATE: </b>{getDate(arrivalDate)}</div>
                                <div className='rcpt-field'><b>DEPARTURE DATE: </b>{getDate(departureDate)}</div>
                                <div className='rcpt-field'><b>ARRIVAL TIME: </b>{arrivalTime}</div>
                                <div className='rcpt-field'><b>DEPARTURE TIME: </b>{departureTime}</div>
                                <div className='rcpt-field'><b>AMOUNT: </b>{accommodationAmount.toLocaleString()}</div>
                                <div className='rcpt-field'><b>SIGN: </b>{`......................................`}</div>
                                <div className='rcpt-field'><b>DATE: </b>{getDate(postingDate)}</div>
                            </div>
                            <div className='rcpt-info'>
                                    ATTENTION:
                                    SMOKING OF CIGARETTES OR ANY KIND OF DRUGS IN THE ROOMIS HIGHLY PROHIBITED.
                                    CIGARETTE SMOKING IS SONLY ALLOWED OUTSIDE THE GREEN AREA. NO WEAPONS OF ANY TYPE IS ALLOWED HERE.
                                    GUEST ARE NOT ALLOWED TO BRING IN ANY KIND OF FOOD OR DRINKS INTO THE PREMISES FOR SAFETY AND SECURITY REASONS.
                                    CCTV IS INSTALLED ALL OVER THE PREMISES, PLEASE BEWEARE!!!!!!!!!!!!!!!!!!!!!!!!!!!!                                 
                            </div>
                            <div className='rcpt-info1'>
                                    <h5><b><u>CLEAN AIR</u></b></h5>
                                    <div>IN ORDER TO KEEP OUR HOTEL SMOKE-FREE WE WILL CHARGE A SUM OF <b>10,000</b> CLEASING FEE
                                    IF SIGNS OF SMOKING ARE FOUND IN THIS ROOM. ALSO, THE MANAGEMENT WILL CHECK YOU OUT WITHOUT REFUND.
                                    THANKS FOR YOUR UNDERSTANDING.
                                    </div>
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>CHECK-IN TIME     12 NOON</th>
                                                <th>CHECK-OUT TIME    12 NOON</th>
                                                <th>LATE CHECK-OUT TIME WILL BE CHARGED 50%</th>
                                            </tr>
                                        </thead>
                                    </table>
                                    <div className='rcpt-agd'>ON SIGNING THIS REGISTRATION FORM</div>
                            </div>
                            <div className='rcpt-info'>
                                WE AGREE THAT THE OWNER WILL NOT BE RESPONSIBLE FOR VALUABLES LEFT IN THE ROOMS 
                                OR PUBLIC AREA OF THIS HOTEL AT ANYTIME BY MYSELF OR ANY VISITOR. FOOD AND BEVERAGES FROM 
                                OUTSIDE ARE NOT ALLOWED INTO THE HOTEL. THIS APPLICATION IS SUBJECT TO THE HOTEL'S DISPLAY RULES AND REGULATION.
                            </div>

                            <div className='rcpt-bx'><b>GUEST NAME: </b>{fullName.toUpperCase()}</div>
                            <div className='rcpt-bx'><b>GUEST SIGNATURE: </b>{'.................................................'}</div>

                            <div className='rcpt-footer'>
                                <div>THANK YOU FOR YOUR PATRONAGE.</div>
                                <div><u>MANAGEMENT</u></div>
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

export default AccommodationReceipt