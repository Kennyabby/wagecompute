import { escapeHtml, safeUrl } from '../../utils/escapeHtml'
import { nameOf } from './employeeFields'

export const DOCUMENTS = [
    ['details', 'Print details', 'Employee Basic and HR Details'],
    ['appointment', 'Appointment letter', 'Appointment Letter'],
    ['guarantor', 'Guarantor form', 'Employee Guarantor Form'],
]

const text = (value) => escapeHtml(value || '--')
const money = (value) => (value ? `N${Number(value).toLocaleString()}` : '')

const allImagesIn = (doc) => new Promise((resolve) => {
    const waiting = [...(doc.images || [])].filter((image) => !image.complete)
    if (!waiting.length) { resolve(); return }
    let left = waiting.length
    const done = () => { left -= 1; if (!left) resolve() }
    waiting.forEach((image) => { image.addEventListener('load', done); image.addEventListener('error', done) })
    // Some never finish. The page is printed without them.
    setTimeout(resolve, 3000)
})

/**
 * Opens one document in its own window and prints it. The window is opened
 * before the company profile is fetched: opened after the wait, the browser
 * takes it for a pop-up and blocks it. Returns false when it was blocked.
 */
export const printEmployeeDocument = async ({ type, employee, loadCompany, company, photo }) => {
    const page = window.open('', '_blank', 'width=950,height=760')
    if (!page) return false
    page.document.write('<p style="font-family:Arial,sans-serif;color:#5d6c63;margin:30px">Preparing the document...</p>')
    const profile = { ...company, ...(await loadCompany()) }
    const title = DOCUMENTS.find(([key]) => key === type)[2]
    const employeeName = nameOf(employee)
    const rows = type === 'guarantor' ? [
        ['Guarantor Name', employee.guarantorName],
        ['Address', employee.guarantorAddress],
        ['Phone Number', employee.guarantorPhoneNo],
        ['Relationship', employee.guarantorRelationship],
        ['Knows Employee For', employee.guarantorKnowsEmploeyeeFor],
        ['Can Vouch', employee.guarantorStance],
    ] : [
        ['Employee ID', employee.i_d],
        ['Full Name', employeeName],
        ['Department', employee.department],
        ['Position', employee.position],
        ['Gender', employee.gender],
        ['Phone Number', employee.phoneNo],
        ['Address', employee.address],
        ['Hired Date', employee.hiredDate],
        ['Bank Name', employee.bankName],
        ['Account Number', employee.accountNo],
        ['Salary', money(employee.salary)],
        ['Expected Work Days', employee.expectedWorkDays],
    ]
    const letter = `
        <p>Dear ${text(employeeName)},</p>
        <p>We are pleased to confirm your appointment as <strong>${text(employee.position)}</strong> in the <strong>${text(employee.department)}</strong> department.</p>
        <p>Your appointment takes effect from <strong>${text(employee.hiredDate)}</strong>. Your annual salary is <strong>${employee.salary ? money(Number(employee.salary) * 12) : '--'}</strong>, subject to company policies and applicable deductions.</p>
        <p>Kindly accept this appointment by signing below.</p>`
    const table = `<table>${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${text(value)}</td></tr>`).join('')}</table>`
    const signature = profile.signatureUrl ? `<img src="${safeUrl(profile.signatureUrl)}" alt="" class="signature" />` : ''
    page.document.open()
    page.document.write(`
        <html>
            <head>
                <title>${title}</title>
                <style>
                    body { font-family: Montserrat, Arial, sans-serif; color: #173829; margin: 30px; }
                    .sheet { border: 1px solid #dbe7df; border-radius: 20px; padding: 28px; }
                    .head { display:flex; justify-content:space-between; gap:20px; align-items:flex-start; border-bottom:1px solid #e8f0eb; padding-bottom:18px; margin-bottom:20px; }
                    .company { display:flex; align-items:center; gap:12px; }
                    .logo { width:80px; height:80px; object-fit:contain; border-radius:8px; }
                    h1 { margin:0; font-size:24px; }
                    p { line-height:1.7; }
                    .photo { width:112px; height:112px; object-fit:cover; border-radius:18px; border:1px solid #dbe7df; }
                    table { width:100%; border-collapse:collapse; margin-top:16px; }
                    th, td { text-align:left; padding:10px 12px; border-bottom:1px solid #edf4ef; font-size:13px; }
                    th { width:30%; color:#6b8175; text-transform:uppercase; font-size:11px; letter-spacing:.06em; }
                    .sign { display:grid; grid-template-columns:1fr 1fr; gap:34px; margin-top:50px; }
                    .signature { display:block; margin-top:6px; max-width:220px; max-height:100px; object-fit:contain; }
                </style>
            </head>
            <body>
                <div class="sheet">
                    <div class="head">
                        <div class="company">
                            ${profile.logoUrl ? `<img class="logo" src="${safeUrl(profile.logoUrl)}" alt="" />` : ''}
                            <div><h1>${title}</h1><p>${text(profile.name)}</p></div>
                        </div>
                        <div>${photo ? `<img class="photo" src="${safeUrl(photo)}" alt="" />` : ''}</div>
                    </div>
                    ${type === 'appointment' ? letter : table}
                    <div class="sign"><div>Employee Signature / Date</div><div>Authorized Signature / Date${signature}</div></div>
                </div>
            </body>
        </html>`)
    page.document.close()
    page.focus()
    await allImagesIn(page.document)
    try { page.print() } catch (error) { /* closed before it was ready */ }
    return true
}
