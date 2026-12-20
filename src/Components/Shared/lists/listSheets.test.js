import { TextDecoder } from 'util'
import * as XLSX from 'xlsx'
import { inspectListFile, makeExport, makeTemplate, readListFile } from './listSheets'

// The browser has these; the test page does not.
global.TextDecoder = TextDecoder

const words = { sheet: 'Employees', one: 'person', many: 'people' }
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
const refuses = (file, reason) => expect(readListFile(file, spec, words)).rejects.toThrow(reason)

test('the template comes back empty, and reads once it is filled', async () => {
    const book = makeTemplate(XLSX, spec, words)
    await refuses(bookFile(book), 'no people')
    Object.assign(book.Sheets.Employees, { B3: { t: 's', v: 'Ada' }, C3: { t: 's', v: '0803' } })
    const { rows } = await readListFile(bookFile(book), spec, words)
    expect(rows).toEqual([{ firstName: 'Ada', phoneNo: '0803', line: 3 }])
    expect(book.SheetNames).toEqual(['Employees', 'Guide', 'Lists'])
})

test('numbers and dates typed into Excel are read as people meant them', async () => {
    const { rows, ignored } = await readListFile(sheetFile([
        ['Our staff'], [], ['Employee ID', 'FIRST NAME', 'Phone number', 'Hired Date', 'Account number', 'Shoe size'],
        [12, 'Ada', 8030000000, 46000, 123456789, 40],
    ]), spec, words)
    expect(rows).toEqual([{ i_d: '12', firstName: 'Ada', phoneNo: '08030000000', hiredDate: '2025-12-09', accountNo: '0123456789', line: 4 }])
    expect(ignored).toEqual(['Shoe size'])
})

test('a product import can choose its sheet, data row and source columns', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Notes']]), 'Read me')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
        ['Inventory from another system'],
        ['Product title', 'Retail price', 'Unused'],
        ['Ignore this row', 0, ''],
        ['Orange drink', 25, 'note'],
        ['Malt drink', 30, 'note'],
    ]), 'Imported items')
    const file = bookFile(book)
    const inspected = await inspectListFile(file, spec, words, { sheetName: 'Imported items' })

    expect(inspected.sheetNames).toEqual(['Read me', 'Imported items'])
    expect(inspected.sheetName).toBe('Imported items')
    expect(inspected.headerRows.find((row) => row.row === 2).headers.map((header) => header.label)).toEqual(['Product title', 'Retail price', 'Unused'])

    const { rows, ignored } = await readListFile(file, spec, words, {
        sheetName: 'Imported items',
        headerRow: 2,
        startRow: 4,
        columnMap: { firstName: 0, salary: 1 },
    })
    expect(rows).toEqual([
        { firstName: 'Orange drink', salary: '25', line: 4 },
        { firstName: 'Malt drink', salary: '30', line: 5 },
    ])
    expect(ignored).toEqual(['Unused'])
})

test('a custom import row must follow its headings and each source column is used once', async () => {
    const file = sheetFile([['Title'], ['Product', 'Price'], ['Drink', 20]], 'a.xlsx')
    const options = { sheetName: 'Sheet1', headerRow: 2, columnMap: { firstName: 0, salary: 1 } }
    await expect(readListFile(file, spec, words, { ...options, startRow: 2 })).rejects.toThrow('after the headings')
    await expect(readListFile(file, spec, words, { ...options, startRow: 3, columnMap: { firstName: 0, salary: 0 } })).rejects.toThrow('more than one field')
})

test('an export can be imported again without changing anything', async () => {
    const person = { i_d: '7', firstName: '=1+1', phoneNo: '08030000000', hiredDate: '2026-03-04', salary: '65000', department: 'Bar' }
    const book = makeExport(XLSX, { columns: spec.columns, rows: [person] }, words)
    expect(book.Sheets.Employees.B2).toEqual({ t: 's', v: '=1+1', z: '@' })
    const { rows } = await readListFile(bookFile(book), spec, words)
    expect(rows[0]).toEqual({ ...person, hiredDate: '04/03/2026', line: 2 })
})

test('a CSV keeps its leading zeros', async () => {
    const { rows } = await readListFile(fileOf(text('Employee ID,First name,Phone number\n007,"Obi, Ada",08030000000\n'), 'a.csv'), spec, words)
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

test('a short list needs only its names, and its template has no Lists sheet', async () => {
    const short = { maxRows: 1000, columns: [{ name: 'documentNo', heading: 'Department ID', type: 'text' }, { name: 'name', heading: 'Department name', type: 'text' }, { name: 'description', heading: 'Description', type: 'text' }] }
    const named = { sheet: 'Departments', one: 'department', many: 'departments' }
    const { rows } = await readListFile(sheetFile([['Department name'], ['Bar'], ['Kitchen']]), short, named)
    expect(rows).toEqual([{ name: 'Bar', line: 2 }, { name: 'Kitchen', line: 3 }])
    const book = makeTemplate(XLSX, short, named)
    expect(book.SheetNames).toEqual(['Departments', 'Guide'])
    await expect(readListFile(bookFile(book), short, named)).rejects.toThrow('no departments')
})

test('a file with a heading written twice can still be read when its columns are matched by hand', async () => {
    const file = sheetFile([['First name', 'First name', 'Salary'], ['Ada', 'Lovelace', '500']], 'a.xlsx')
    await expect(readListFile(file, spec, words)).rejects.toThrow('twice')
    const inspected = await inspectListFile(file, spec, words)
    expect(inspected.headerRow).toBe(1)
    const { rows } = await readListFile(file, spec, words, { sheetName: inspected.sheetName, headerRow: 1, startRow: 2, columnMap: { firstName: 0, salary: 2 } })
    expect(rows).toEqual([{ firstName: 'Ada', salary: '500', line: 2 }])
})
