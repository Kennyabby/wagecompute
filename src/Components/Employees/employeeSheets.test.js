import { TextDecoder } from 'util'
import * as XLSX from 'xlsx'
import { makeExport, makeTemplate, readEmployeeFile } from './employeeSheets'

// The browser has these; the test page does not.
global.TextDecoder = TextDecoder

const spec = {
    maxRows: 1000,
    columns: [
        { name: 'i_d', heading: 'Employee ID', type: 'text' },
        { name: 'firstName', heading: 'First name', type: 'text' },
        { name: 'phoneNo', heading: 'Phone number', type: 'phone' },
        { name: 'hiredDate', heading: 'Hired date', type: 'date' },
        { name: 'accountNo', heading: 'Account number', type: 'digits' },
        { name: 'salary', heading: 'Salary (monthly, naira)', type: 'number' },
        { name: 'department', heading: 'Department', type: 'text', from: 'Departments', options: ['Sales', 'Bar'] },
    ],
}
const fileOf = (bytes, name) => ({ name, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer })
const bookFile = (book, name = 'a.xlsx', bookType = 'xlsx') => fileOf(XLSX.write(book, { type: 'buffer', bookType }), name)
const sheetFile = (rows, name) => { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet1'); return bookFile(book, name) }
const text = (value) => Buffer.from(value, 'utf8')
const refuses = (file, words) => expect(readEmployeeFile(file, spec)).rejects.toThrow(words)

test('the template comes back empty, and reads once it is filled', async () => {
    const book = makeTemplate(XLSX, spec)
    await refuses(bookFile(book), 'no people')
    Object.assign(book.Sheets.Employees, { B3: { t: 's', v: 'Ada' }, C3: { t: 's', v: '0803' } })
    const { rows } = await readEmployeeFile(bookFile(book), spec)
    expect(rows).toEqual([{ firstName: 'Ada', phoneNo: '0803', line: 3 }])
    expect(book.SheetNames).toEqual(['Employees', 'Guide', 'Lists'])
})

test('numbers and dates typed into Excel are read as people meant them', async () => {
    const { rows, ignored } = await readEmployeeFile(sheetFile([
        ['Our staff'], [], ['Employee ID', 'FIRST NAME', 'Phone number', 'Hired Date', 'Account number', 'Shoe size'],
        [12, 'Ada', 8030000000, 46000, 123456789, 40],
    ]), spec)
    expect(rows).toEqual([{ i_d: '12', firstName: 'Ada', phoneNo: '08030000000', hiredDate: '2025-12-09', accountNo: '0123456789', line: 4 }])
    expect(ignored).toEqual(['Shoe size'])
})

test('an export can be imported again without changing anything', async () => {
    const person = { i_d: '7', firstName: '=1+1', phoneNo: '08030000000', hiredDate: '2026-03-04', salary: '65000', department: 'Bar' }
    const book = makeExport(XLSX, { columns: spec.columns, rows: [person] })
    expect(book.Sheets.Employees.B2).toEqual({ t: 's', v: '=1+1', z: '@' })
    const { rows } = await readEmployeeFile(bookFile(book), spec)
    expect(rows[0]).toEqual({ ...person, hiredDate: '04/03/2026', line: 2 })
})

test('a CSV keeps its leading zeros', async () => {
    const { rows } = await readEmployeeFile(fileOf(text('Employee ID,First name,Phone number\n007,"Obi, Ada",08030000000\n'), 'a.csv'), spec)
    expect(rows).toEqual([{ i_d: '007', firstName: 'Obi, Ada', phoneNo: '08030000000', line: 2 }])
})

test('files that are not plain spreadsheets are refused', async () => {
    await refuses(fileOf(text('MZ'), 'a.exe'), 'Choose an Excel')
    await refuses(sheetFile([['Employee ID', 'First name']], 'a.xlsm'), 'Choose an Excel')
    await refuses(fileOf(text('MZ not a workbook'), 'a.xlsx'), 'does not match its name')
    await refuses(sheetFile([['Employee ID', 'First name']], 'a.csv'), 'does not match its name')
    await refuses(fileOf(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), 'a.xlsx'), 'password')
    await refuses(fileOf(Buffer.concat([text('PK'), Buffer.alloc(60)]), 'a.xlsx'), 'damaged')
    await refuses({ name: 'a.xlsx', size: 3 * 1024 * 1024 }, 'larger than 2 MB')
    await refuses({ name: 'a.xlsx', size: 0 }, 'empty')
    const macros = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(macros, XLSX.utils.aoa_to_sheet([['Employee ID', 'First name'], ['1', 'A']]), 'S')
    macros.vbaraw = Buffer.from('macro')
    await refuses(bookFile(macros, 'a.xlsx', 'xlsm'), 'macros')
})

test('headings that are missing, repeated or in error are explained', async () => {
    await refuses(sheetFile([['a', 'b'], ['1', '2']], 'a.xlsx'), 'headings were not recognised')
    await refuses(sheetFile([['Employee ID', 'First name', 'First name'], ['1', 'A', 'B']], 'a.xlsx'), 'twice')
    const many = [['Employee ID', 'First name'], ...Array.from({ length: 1001 }, (_, i) => [i + 1, 'A'])]
    await refuses(sheetFile(many, 'a.xlsx'), 'more than 1,000')
})
