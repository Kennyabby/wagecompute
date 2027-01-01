import '../../Shared/receiptSheet.css'
import './SalesReport.css'
import { useState, useContext, useRef, useEffect } from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../../utils/exportAddress';
import { useStaffDebt } from '../../Shared/staffDebt';
import { movedOf } from '../salesFields';
import { soldFrom } from '../../../Resources/locations';

const SalesReport = ({
    reportSales, multiple,
    fromDate,
    toDate,
    saleEmployee,
    setShowReport,
}) => {
    const { getDate, paymentMethods,
        companyRecord, centralCompany,
        wrhs,
        employees
    } = useContext(ContextProvider)


    // Where staff are not charged the same columns show what was not paid, and
    // the recovery table is left out.
    const { on: staffDebt } = useStaffDebt()
    const owedWord = staffDebt ? 'DEBT' : 'NOT PAID'
    const totalOwed = Number(reportSales.totalDebt || 0) + Number(reportSales.totalShortage || 0) + movedOf(reportSales.record)
    const totalShort = (reportSales.record || []).reduce((sum, row) => sum + Number(row.shortfall || 0), 0)
    const targetRef = useRef(null)
    const [payPoints, setPayPoints] = useState({})
    const [salesUnits, setSalesUnits] = useState({})
    const [payPointAccounts, setPayPointAccounts] = useState({})
    const [reportEmployees, setReportEmployees] = useState([])
    const [reportAllSales, setReportAllSales] = useState({})
    const [reportAllPayPoints, setReportAllPaypoints] = useState({})
    const [reportAllSalesUnits, setReportAllSalesUnits] = useState({})
    const [reportAllSalesDebts, setReportAllSalesDebts] = useState({})


    useEffect(() => {
        const payAccounts = paymentMethods.reduce((obj, method) => {
            if (method.name !== 'cash') {
                obj[method.name] = `${method.i_d}-${method.account}`
            } else {
                obj[method.name] = `${method.i_d}`
            }
            return obj
        }, {})
        const payPointz = paymentMethods.reduce((obj, method) => {
            obj[method.name] = ''
            return obj
        }, {})
        setPayPointAccounts({ ...payAccounts, 'Employee': 'EMPLOYEE' })
        setPayPoints({ ...payPointz })

        const sunits = wrhs.filter(soldFrom).reduce((sunit, wrh) => {
            sunit[wrh.name] = { ...payPointz };
            return sunit;   
        }, {})
        setSalesUnits(sunits)
    }, [paymentMethods, wrhs])

    useEffect(() => {
        var reportEmps = []
        setReportEmployees([])
        reportSales.record.forEach((sale) => {
            employees.forEach((emp) => {
                if (emp.i_d === sale.employeeId && !reportEmps.includes(emp)) {
                    reportEmps = reportEmps.concat(emp)
                    setReportEmployees((reportEmployees) => {
                        return [...reportEmployees, emp]
                    })
                }
            })
        })

        employees.forEach((emp) => {
            var allDebt = 0
            var allSales = 0
            var allDebtRecovered = 0
            var allShort = 0
            reportSales.record.forEach((sale) => {
                if (emp.i_d === sale.employeeId) {
                    allSales += Number(sale.bankSales) + Number(sale.cashSales) + Number(sale.debt) + Number(sale.shortage) + movedOf([sale])
                    allDebt += Number(sale.debt) + Number(sale.shortage) + movedOf([sale])
                    allShort += Number(sale.shortfall || 0)
                    allDebtRecovered += Number(sale.debtRecovered ? sale.debtRecovered : 0)
                }
            })
            setReportAllSales((reportAllSales) => {
                return { ...reportAllSales, [emp.i_d]: { allSales, allDebt, allDebtRecovered, allShort } }
            })
        })

        var newPayPoints = {}
        Object.keys(payPoints).forEach((payPoint) => {
            newPayPoints[payPoint] = {}
            reportSales.record.forEach((record) => {
                employees.forEach((emp) => {
                    if (record.employeeId === emp.i_d) {
                        if (payPoint !== 'Employee') {
                            newPayPoints[payPoint][emp.i_d] = 0
                        } else {
                            if (!newPayPoints[payPoint][emp.i_d]) {
                                newPayPoints[payPoint][emp.i_d] = 0
                            }
                        }

                        reportSales.record.forEach((sale) => {
                            if (emp.i_d === sale.employeeId) {
                                Object.keys(salesUnits).forEach((unit) => {
                                    newPayPoints[payPoint][emp.i_d] += Number(sale[unit][payPoint] || 0)
                                })
                            }
                        })

                        Object.keys(salesUnits).forEach((unit) => {
                            record.recoverdList?.forEach((recovery) => {
                                if (record.salesPoint === unit) {
                                    // A guest paying the booking is counted under Accommodation.
                                    if (!recovery.settledByGuestPayment && recovery['recoveryPoint'] === payPoint && recovery['recoveryEmployeeId'] === emp.i_d) {
                                        newPayPoints[payPoint][emp.i_d] += Number(recovery['recoveryAmount'] || 0)
                                    }
                                }
                            })
                        })
                    }
                })
            })
        })
        setReportAllPaypoints(newPayPoints)

        var newSaleUnits = {}
        Object.keys(salesUnits).forEach((saleunit) => {
            newSaleUnits[saleunit] = {}
            Object.keys(payPoints).forEach((paypoint) => {
                newSaleUnits[saleunit][paypoint] = 0
                reportSales.record.forEach((record) => {
                    newSaleUnits[saleunit][paypoint] += Number(record[saleunit][paypoint] || 0)
                    record.recoverdList?.forEach((recovery) => {
                        if (!recovery.settledByGuestPayment && recovery['recoveryPoint'] === paypoint && record.salesPoint === saleunit) {
                            newSaleUnits[saleunit][paypoint] += Number(recovery['recoveryAmount'] || 0)
                        }
                    })
                })
            })
        })
        setReportAllSalesUnits(newSaleUnits)

        var newDebtUnits = {}
        Object.keys(salesUnits).forEach((saleunit) => {
            newDebtUnits[saleunit] = 0
            reportSales.record.forEach((record) => {
                if (record.salesPoint === saleunit) {
                    newDebtUnits[saleunit] += Number(record.debt) + Number(record.shortage) + movedOf([record]) - Number(record.debtRecovered || 0)
                }
            })
        })
        setReportAllSalesDebts(newDebtUnits)
    }, [reportSales, payPoints, salesUnits, employees])


    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin: 0.1,
            filename: `SALES REPORT - FROM ${getDate(fromDate)} TO ${getDate(toDate)}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            // useCORS: without it, a remote (Google Drive-hosted) logo image
            // taints html2canvas's canvas and renders blank in the exported
            // PDF instead of throwing, confirmed working elsewhere in this
            // app (BusinessPartners.js's QR code image uses the same flag).
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'in', format: 'A4', orientation: 'landscape' }
        };
        return withReportAddress(element, {}, 'Sales Report', () => html2pdf().set(options).from(element).save());
    };
    return (
        <>
            {<div className='payslip'>
                <div className='cancelslip'
                    onClick={() => {
                        setShowReport(false)
                    }}
                >
                    Close
                </div>
                <div className='mainslip'>
                    <div className="paper-sheet" ref={targetRef}>
                        <div className="">
                            <div className="prr-row1">
                                <div>
                                    <div className="">
                                        <div className="prr-row headerrow">
                                            <div className='invhead'>
                                                <div className="billfrom">
                                                    {centralCompany?.logoUrl && <img src={centralCompany.logoUrl} alt="" className="payee-report-logo" crossOrigin="anonymous" />}
                                                    <h4 className='payeecompany'><strong>{companyRecord.name.toUpperCase()}</strong></h4>
                                                    {/* <p className='billfrompayee'>{`Address: ${companyRecord.address}, ${companyRecord.city}, ${companyRecord.state}, ${companyRecord.country}.`}</p>
                                                <p className='billfrompayee'>{`Email: ${companyRecord.emailid}`}</p> */}
                                                    <p className='billfrompayee' data-report-address style={{ display: 'none' }} />
                                                    <p className='billfrompayee'>{`SALES FROM `}<b>{`${getDate(fromDate)}`}</b>{` TO `}<b>{`${getDate(toDate)}`}</b></p>
                                                    <p className='billfrompayee'>Created Date: <b>{getDate()}</b></p>
                                                </div>
                                            </div>
                                        </div>
                                        <div className='tablecover'>
                                            <div>SALES SUMMARY</div>
                                            <table className="prr-table payeetable">
                                                <thead>
                                                    <tr>
                                                        <th><h8 className='prr-theader'>NAMES</h8></th>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <th><h8 className='prr-theader'>{emp.firstName}</h8></th>
                                                            )
                                                        })}
                                                        <th><h8 className='prr-theader'>TOTAL</h8></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr>
                                                        <td className='prr-ttrow'> </td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <th><h8 className='prr-ttrow'>{'₦'}</h8></th>
                                                            )
                                                        })}
                                                        <td className='prr-ttrow'>₦</td>
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>SALES</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number((reportAllSales[emp.i_d]?.['allSales'] || 0).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number((Number(reportSales.totalCashSales) + Number(reportSales.totalBankSales) + totalOwed).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>{owedWord}</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number((reportAllSales[emp.i_d]?.['allDebt'] || 0).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number(totalOwed.toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>TOTAL</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number(((reportAllSales[emp.i_d]?.['allSales'] || 0) - (reportAllSales[emp.i_d]?.['allDebt'] || 0)).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number((Number(reportSales.totalCashSales) + Number(reportSales.totalBankSales)).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                    {totalShort > 0 ? (
                                                        <tr>
                                                            <td className='prr-ttrow'>SHORT, PUT TO ACCOUNTS</td>
                                                            {reportEmployees.map((emp) => <td key={emp.i_d} className='prr-ttrow'>{Number((reportAllSales[emp.i_d]?.['allShort'] || 0).toFixed(2)).toLocaleString()}</td>)}
                                                            <td className='prr-ttrow'>{Number(totalShort.toFixed(2)).toLocaleString()}</td>
                                                        </tr>
                                                    ) : null}
                                                </tbody>
                                            </table>
                                            <div>SUMMARY OF DAILY COLLECTIONS</div>
                                            <table className="prr-table payeetable">
                                                <thead>
                                                    <tr>
                                                        <th><h8 className='prr-theader'>NAMES</h8></th>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <th><h8 className='prr-theader'>{emp.firstName}</h8></th>
                                                            )
                                                        })}
                                                        <th><h8 className='prr-theader'>TOTAL</h8></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr>
                                                        <td className='prr-ttrow'>PAYMENT POINT</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <th><h8 className='prr-ttrow'>{'₦'}</h8></th>
                                                            )
                                                        })}
                                                        <td className='prr-ttrow'>₦</td>
                                                    </tr>
                                                    {Object.keys(payPoints).map((payPoint) => {
                                                        var totalPaypointAmount = 0
                                                        return (
                                                            <tr>
                                                                <td className='prr-ttrow'>{payPointAccounts[payPoint]}</td>
                                                                {reportEmployees.map((emp) => {
                                                                    totalPaypointAmount += reportAllPayPoints[payPoint]?.[emp.i_d] || 0
                                                                    return (
                                                                        <td className='prr-ttrow'>{Number((reportAllPayPoints[payPoint]?.[emp.i_d] || 0).toFixed(2)).toLocaleString()}</td>
                                                                    )

                                                                })}
                                                                <td className='prr-ttrow'>{Number((totalPaypointAmount).toFixed(2)).toLocaleString()}</td>
                                                            </tr>
                                                        )
                                                    })}
                                                    <tr>
                                                        <td className='prr-ttrow'>TOTAL</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number(((reportAllSales[emp.i_d]?.['allSales'] || 0) + Number(reportAllSales[emp.i_d]?.['allDebtRecovered'] || 0) - (reportAllSales[emp.i_d]?.['allDebt'] || 0)).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}

                                                        {<td className='prr-ttrow'>{Number((Number(reportSales.totalCashSales) + Number(reportSales.totalBankSales) + Number(reportSales.totalDebtRecovered)).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                </tbody>
                                            </table>
                                            <div>DAILY SALES SUMMARY</div>
                                            <table className="prr-table payeetable">
                                                <thead>
                                                    <tr>
                                                        <th><h8 className='prr-theader'>PAYMENT POINT</h8></th>
                                                        {Object.keys(payPoints).map((paypoint) => {
                                                            return (
                                                                <th><h8 className='prr-theader'>{payPointAccounts[paypoint]}</h8></th>
                                                            )
                                                        })}
                                                        <th><h8 className='prr-theader'>SUB TOTAL</h8></th>
                                                        <th><h8 className='prr-theader'>{owedWord}</h8></th>
                                                        <th><h8 className='prr-theader'>TOTAL</h8></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr>
                                                        <td className='prr-ttrow'>SALES UNIT</td>
                                                        {Object.keys(payPoints).map(() => {
                                                            return (
                                                                <td className='prr-ttrow'>₦</td>
                                                            )
                                                        })}
                                                        <td className='prr-ttrow'>₦</td>
                                                        <td className='prr-ttrow'>₦</td>
                                                        <td className='prr-ttrow'>₦</td>
                                                    </tr>
                                                    {Object.keys(salesUnits).map((salesunit) => {
                                                        var totalSaleUnitAmount = 0
                                                        return (
                                                            <tr>
                                                                <td className='prr-ttrow'>{salesunit.toUpperCase()}</td>
                                                                {Object.keys(payPoints).map((paypoint) => {
                                                                    if (reportAllSalesUnits[salesunit]) {
                                                                        totalSaleUnitAmount += reportAllSalesUnits[salesunit][paypoint]
                                                                        return (
                                                                            <td className='prr-ttrow'>{Number((reportAllSalesUnits[salesunit][paypoint]).toFixed(2)).toLocaleString()}</td>
                                                                        )
                                                                    } else {
                                                                        return (
                                                                            <td className='prr-ttrow'>0</td>
                                                                        )
                                                                    }
                                                                })}
                                                                {<td className='prr-ttrow'>{Number((totalSaleUnitAmount).toFixed(2)).toLocaleString()}</td>}
                                                                {reportAllSalesDebts[salesunit] !== undefined && <td className='ttrow'>{Number((reportAllSalesDebts[salesunit]).toFixed(2)).toLocaleString()}</td>}
                                                                {reportAllSalesDebts[salesunit] !== undefined && <td className='ttrow'>{Number((totalSaleUnitAmount + reportAllSalesDebts[salesunit]).toFixed(2)).toLocaleString()}</td>}
                                                            </tr>
                                                        )
                                                    })}
                                                    <tr>
                                                        <td className='prr-ttrow'>TOTAL</td>
                                                        {Object.keys(payPoints).map((paypoint) => {
                                                            var totalPaypointAmount = 0
                                                            Object.keys(salesUnits).forEach((salesunit) => {
                                                                if (reportAllSalesUnits[salesunit]) {
                                                                    totalPaypointAmount += reportAllSalesUnits[salesunit][paypoint]
                                                                }
                                                            })
                                                            return (
                                                                <td className='prr-ttrow'>{Number((totalPaypointAmount).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number((Number(reportSales.totalCashSales) + Number(reportSales.totalBankSales) + Number(reportSales.totalDebtRecovered)).toFixed(2)).toLocaleString()}</td>}
                                                        {<td className='prr-ttrow'>{Number((totalOwed - Number(reportSales.totalDebtRecovered)).toFixed(2)).toLocaleString()}</td>}
                                                        {<td className='prr-ttrow'>{Number((totalOwed + Number(reportSales.totalCashSales) + Number(reportSales.totalBankSales)).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                </tbody>
                                            </table>
                                            {staffDebt ? <><div style={{ marginTop: '120px' }}></div>
                                            <div>DAILY DEBT RECOVERY</div>
                                            <table className="prr-table payeetable">
                                                <thead>
                                                    <tr>
                                                        <th><h8 className='prr-theader'>NAMES</h8></th>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <th><h8 className='prr-theader'>{emp.firstName}</h8></th>
                                                            )
                                                        })}

                                                        <th><h8 className='prr-theader'>TOTAL</h8></th>
                                                        {/* <th><h8 className='theader'>MODE OF PAYMENT</h8></th> */}
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr>
                                                        <td className='prr-ttrow'> </td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>₦</td>
                                                            )
                                                        })}
                                                        <td className='prr-ttrow'>₦</td>
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>DEBT</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number((reportAllSales[emp.i_d]['allDebt']).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number(totalOwed.toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>DEBTS RECOVERED</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number((reportAllSales[emp.i_d]['allDebtRecovered']).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number((Number(reportSales.totalDebtRecovered ? reportSales.totalDebtRecovered : 0)).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                    <tr>
                                                        <td className='prr-ttrow'>OUTSTANDING DEBT</td>
                                                        {reportEmployees.map((emp) => {
                                                            return (
                                                                <td className='prr-ttrow'>{Number((reportAllSales[emp.i_d]['allDebt'] - reportAllSales[emp.i_d]['allDebtRecovered']).toFixed(2)).toLocaleString()}</td>
                                                            )
                                                        })}
                                                        {<td className='prr-ttrow'>{Number((totalOwed - Number(reportSales.totalDebtRecovered ? reportSales.totalDebtRecovered : 0)).toFixed(2)).toLocaleString()}</td>}
                                                    </tr>
                                                </tbody>
                                            </table></> : null}
                                            {/* <div className='signature'>                                
                                           
                                            <div className='sign'>
                                                <div>SIGNED BY: (MANAGING DIRECTOR)</div>
                                            </div>
                                        </div> */}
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

export default SalesReport