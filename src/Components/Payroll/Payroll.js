// First, so that the receipts of other modules, which use these rules, keep
// the order they have always loaded in.
import '../Shared/receiptSheet.css'

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoArrowBack, IoCreateOutline, IoFunnelOutline, IoPrintOutline, IoSaveOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import Avatar from '../Shared/lists/Avatar'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import PayrollExport from './PayrollExport'
import PayrollPanel from './PayrollPanel'
import PaySlip from './PaySlip'
import { COLUMNS, FIRST_SORT, MONTH_COLUMNS, NO_FILTERS, VIEWS, choicesOf, countOf, figure, inOrder, listLines, matches, money, monthOf, monthText, peopleText, sumOf, worries } from './payrollFields'
import { useStaffDebt } from '../Shared/staffDebt'
import './Payroll.css'

const WITHOUT_COLUMNS = [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'position', label: 'Position' }, { key: 'hiredDate', label: 'Hired', date: true }]

const Payroll = () => {
    const { on: staffDebt } = useStaffDebt()
    const { storePath, fetchServer, server, intervalPeriod, company, companyRecord, centralCompany, attendance, fileSrc, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)

    const [page, setPage] = useKept('page', 'people')
    const [period, setPeriod] = useKept('period', '')
    const [view, setView] = useKept('view', 'all')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [monthSort, setMonthSort] = useKept('monthSort', { key: 'period', down: true })
    const [openKey, setOpenKey] = useKept('openKey', null)
    const [side, setSide] = useKept('side', 'slip')
    const [months, setMonths] = useState(null)
    const [monthsFailed, setMonthsFailed] = useState('')
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [slip, setSlip] = useState(null)
    const [asking, setAsking] = useState('') // 'export', 'saveAll', 'workOut' or 'months'
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const wanted = useRef('')
    const answered = useRef('')
    const { asked, from, back, done } = useAskedFor('month')
    const linkTo = useModuleLink()

    useEffect(() => {
        storePath('payroll')
        document.title = 'Payroll | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    const loadMonths = async () => {
        const resp = await ask('payroll/months')
        if (resp?.err || !resp?.months) { setMonthsFailed(resp?.mess || 'Payroll could not be loaded. Check the connection and try again.'); return }
        setMonthsFailed('')
        setMonths(resp.months)
    }
    const loadMonth = async (which = wanted.current) => {
        if (!which) return
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('payroll/month', monthOf(which))
        if (turn.current !== mine) return
        if (resp?.err || !resp?.lines) setFailed(resp?.mess || 'The month could not be loaded. Check the connection and try again.')
        else { setData(resp); setFailed('') }
    }

    // Again when attendance is posted or someone else saves a slip: the live
    // update changes `attendance`.
    useEffect(() => {
        if (!company) return
        loadMonths()
        loadMonth()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, attendance])
    useEffect(() => {
        const timer = setInterval(() => { loadMonths(); loadMonth() }, intervalPeriod)
        return () => clearInterval(timer)
        // The loaders are remade on every render; this is what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])
    useEffect(() => {
        wanted.current = period
        setFailed('')
        if (period && company) loadMonth(period)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [period, company])
    useEffect(() => {
        if (!months) return
        // Once for each link: the months are read again every few minutes, and
        // that must not undo a month chosen since.
        if (asked && answered.current !== asked && months.some((month) => month.period === asked)) { answered.current = asked; setPeriod(asked); setPage('people') }
        else if (months.length && !months.some((month) => month.period === period)) setPeriod(months[0].period)
        // Only when the months arrive or a link asks for one.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [months, asked])

    const own = data?.period === period ? data : null
    const lines = useMemo(() => own?.lines || [], [own])
    const without = useMemo(() => own?.without || [], [own])
    const month = period ? monthOf(period) : {}
    const rows = useMemo(() => (view === 'without' ? [] : listLines(lines, { ...filters, view, query, sort })), [lines, filters, view, query, sort])
    const withoutRows = useMemo(() => inOrder(without.filter((person) => matches(person, query)), WITHOUT_COLUMNS.some(({ key }) => key === sort.key) ? sort : FIRST_SORT), [without, query, sort])
    const monthRows = useMemo(() => inOrder(months || [], monthSort, 'period'), [months, monthSort])
    const line = openKey ? lines.find((entry) => entry.key === openKey) : null
    const lockOf = (entry) => own?.posts.find((post) => post.no === entry.no)?.locked || ''
    const unsaved = lines.filter((entry) => !entry.saved && !lockOf(entry) && !(entry.listed && entry.noSalary))
    const noSalary = lines.filter((entry) => entry.listed && entry.noSalary && !lockOf(entry))
    // Above zero while something on this page has not reached the accounts.
    const apart = own ? Math.round((sumOf(lines, 'gross') - (own.accounts?.gross || 0)) * 100) / 100 : 0
    const maySetPay = companyRecord?.status === 'admin' || companyRecord?.access === 'admin' || !!companyRecord?.permissions?.includes('all')
    const needsPay = lines.filter((entry) => entry.needsPay && !lockOf(entry))
    const lockedPosts = (own?.posts || []).filter((post) => post.locked)
    // The next one in the order on screen that nobody has saved yet.
    const at = line ? rows.findIndex((entry) => entry.key === line.key) : -1
    const next = line ? [...rows.slice(at + 1), ...rows.slice(0, Math.max(at, 0))].find((entry) => !entry.saved && entry.key !== line.key && !lockOf(entry)) || rows[at + 1] || null : null
    const photoOf = (entry) => fileSrc(entry.profilePhotoId, 'small')
    const photoLarge = (entry) => fileSrc(entry.profilePhotoId)
    const logoUrl = centralCompany?.logoUrl || ''

    const choosePeriod = (which) => { setOpenKey(null); setPeriod(which); if (asked && which !== asked) done() }
    const openMonth = (entry) => { setPage('people'); setView('all'); setQuery(''); setFilters(NO_FILTERS); setSide('slip'); setPeriod(entry.period); setOpenKey(entry.key); if (asked && asked !== entry.period) done() }

    const save = async (body) => {
        const resp = await ask('payroll/save', body)
        if (resp.err || !resp.line) {
            if (resp.code === 'CHANGED') loadMonth()
            return { problem: resp.mess || 'It could not be saved. Check the connection and try again.' }
        }
        setData((current) => (current?.period === resp.line.period ? { ...current, lines: current.lines.map((entry) => (entry.key === resp.line.key ? resp.line : entry)) } : current))
        say(`Pay slip of ${resp.line.name || resp.line.id} saved.${resp.filled ? ` Missing pay was filled in for ${peopleText(resp.filled)} more.` : ''}`)
        loadMonths()
        // What the accounts hold has moved, and the save may have filled in
        // pay for others, whose slips are then a new version.
        await loadMonth()
        return { line: resp.line }
    }
    const fix = async (path, body) => {
        const resp = await ask(path, body)
        if (resp.err || !resp.done) {
            if (resp.code === 'CHANGED') loadMonth()
            return resp.mess || 'It could not be saved. Please try again.'
        }
        await Promise.all([loadMonth(), loadMonths()])
        setOpenKey(resp.key)
        say('Corrected.')
        return ''
    }
    const during = async (work) => {
        if (busy) return
        setBusy(true)
        setProblem('')
        const failure = await work()
        setBusy(false)
        if (failure) setProblem(failure)
        else setAsking('')
    }
    const saveAll = () => during(async () => {
        const resp = await ask('payroll/saveAll', { ...month, slips: unsaved.map(({ key, version }) => ({ key, version })) })
        await Promise.all([loadMonth(), loadMonths()])
        if (resp.err || resp.saved === undefined) return resp.mess || 'They could not be saved. Please try again.'
        if (resp.changed) return `${countOf(resp.saved, 'pay slip was', 'pay slips were')} saved. ${countOf(resp.changed, 'other had', 'others had')} changed since this page loaded, so check the figures and save again.`
        if (resp.noSalary) return `${countOf(resp.saved, 'pay slip was', 'pay slips were')} saved. ${peopleText(resp.noSalary)} ${resp.noSalary === 1 ? 'has' : 'have'} no salary on record and ${resp.noSalary === 1 ? 'is' : 'are'} left. Press Fix pay beside ${resp.noSalary === 1 ? 'the name' : 'each name'}.`
        say(`${countOf(resp.saved, 'pay slip', 'pay slips')} saved.`)
        return ''
    })
    const workOut = () => during(async () => {
        const resp = await ask('payroll/workOutPay', month)
        await Promise.all([loadMonth(), loadMonths()])
        if (resp.err || resp.people === undefined) return resp.mess || 'The pay could not be worked out. Please try again.'
        say(`Pay worked out for ${peopleText(resp.people)}, ${money(resp.total)} in all.`)
        return ''
    })
    const saveNotes = async (notes) => {
        const resp = await ask('payroll/notes', { notes })
        if (resp.err || !resp.notes) return resp.mess || 'The notes could not be saved. Please try again.'
        setData((current) => ({ ...current, notes: resp.notes }))
        say('Notes saved.')
        return ''
    }

    const onFilter = (event) => { const { name, value } = event.target; setFilters((current) => ({ ...current, [name]: value })) }
    const narrowed = !!query.trim() || Object.values(filters).some(Boolean)
    const many = (own?.posts || []).length > 1
    const choice = (name, label, options) => (
        <Field label={label}>
            <select name={name} value={filters[name]} onChange={onFilter}>
                {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
        </Field>
    )
    const listOf = (key, all) => [['', all], ...choicesOf(lines, key).map((name) => [name, name])]
    const saved = lines.filter((entry) => entry.saved).length
    const summary = () => {
        if (!own) return 'Pay slips worked out from each month\'s attendance.'
        if (!lines.length) return `Nobody has attendance for ${monthText(month)}.`
        return `${monthText(month)}: ${peopleText(new Set(lines.map((entry) => entry.id)).size)}, ${money(sumOf(lines, 'net'))} to pay. ${saved === lines.length ? 'Every pay slip is saved.' : `${countOf(lines.length - saved, 'pay slip is', 'pay slips are')} not saved.`}`
    }

    return (
        <main className='ux pay'>
            <SectionHead
                title='Payroll'
                description={summary()}
                actions={(
                    <>
                        {asked && from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        <Button disabled={page === 'people' ? !lines.length : !months?.length} onClick={() => setAsking(page === 'people' ? 'export' : 'months')}><IoPrintOutline /> {page === 'people' ? 'Print or export' : 'Export months'}</Button>
                        {page === 'people' && unsaved.length ? <Button variant='primary' onClick={() => { setProblem(''); setAsking('saveAll') }}><IoSaveOutline /> Save all pay ({unsaved.length})</Button> : null}
                    </>
                )}
            />
            <div className='pay-top'>
                <Tabs label='Pay slips or months' items={[{ key: 'people', label: 'Pay slips' }, { key: 'months', label: `Months${months ? ` (${months.length})` : ''}` }]} value={page} onChange={setPage} />
                {page === 'people' && months?.length ? (
                    <select className='ux-input' aria-label='Month' value={period} onChange={(event) => choosePeriod(event.target.value)}>
                        {months.map((entry) => <option key={entry.period} value={entry.period}>{monthText(entry)}{entry.saved < entry.slips ? ` (${entry.slips - entry.saved} not saved)` : ''}</option>)}
                    </select>
                ) : null}
            </div>
            {!months ? (
                <Card flush>{monthsFailed ? <LoadFailed onRetry={() => { setMonthsFailed(''); loadMonths() }}>{monthsFailed}</LoadFailed> : <Loading label='Loading payroll' rows={6} />}</Card>
            ) : !months.length ? (
                <Card flush><Empty title='No attendance yet'>Pay is worked out from the days people worked. Post a month on the Attendance page first.{linkTo('attendance', {}, 'Payroll') ? <div className='pay-more'><Button small onClick={linkTo('attendance', {}, 'Payroll')}>Open Attendance</Button></div> : null}</Empty></Card>
            ) : page === 'months' ? (
                <>
                    <div className='ux-toolbar'><SortSelect label='Sort months' columns={MONTH_COLUMNS} sort={monthSort} onSort={setMonthSort} /><span className='ux-count' role='status'>{countOf(months.length, 'month', 'months')}</span></div>
                    <Card flush>
                        <Paged rows={monthRows} label='months' keepAs='months' resetKey={`${monthSort.key}|${monthSort.down}`}>{(shown) => (
                            <table className='ux-table'>
                                <thead><tr>{MONTH_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={monthSort} onSort={setMonthSort} />)}</tr></thead>
                                <tbody>
                                    {shown.map((entry) => (
                                        <tr key={entry.period} className='is-link' onClick={() => { choosePeriod(entry.period); setPage('people') }}>
                                            <td><button type='button' className='ux-row-button'>{monthText(entry)}</button>{entry.needsPay ? <span className='pay-beside'><Tag tone='bad'>{entry.needsPay} without pay</Tag></span> : null}</td>
                                            <td data-label='People'>{entry.people}</td>
                                            <td data-label='Pay slips saved'>{entry.saved === entry.slips ? <Tag tone='good'>All {entry.saved}</Tag> : `${entry.saved} of ${entry.slips}`}</td>
                                            <td data-label='Gross pay'>{money(entry.gross)}</td>
                                            <td data-label='Deductions'>{money(entry.deductions)}</td>
                                            <td data-label='Net pay'>{money(entry.net)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}</Paged>
                    </Card>
                    <p className='ux-note pay-more'>Pay slips nobody has saved count here for their pay alone. Open the month to see {staffDebt ? 'their debts' : 'their deductions'}.</p>
                </>
            ) : (
                <>
                    {failed && own ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={() => loadMonth()}>Try again</Button>}>{failed}</Notice></div> : null}
                    {needsPay.length ? (
                        <div className='ux-message'><Notice tone='warn' title={`${peopleText(needsPay.length)} ${needsPay.length === 1 ? 'has' : 'have'} no pay in the accounts for this month`} action={<Button small onClick={() => { setProblem(''); setAsking('workOut') }}>Work out pay</Button>}>It was posted without pay, so reports show no salary cost for them. Saving any pay slip of this month also puts it right.</Notice></div>
                    ) : null}
                    {noSalary.length ? (
                        <div className='ux-message'><Notice tone='warn' title={`${peopleText(noSalary.length)} worked and ${noSalary.length === 1 ? 'has' : 'have'} no salary on record`} action={<Button small onClick={() => { setSide('slip'); setOpenKey(noSalary[0].key) }}>{noSalary.length === 1 ? 'Fix it' : 'Fix the first one'}</Button>}>The accounts show nothing for {noSalary.slice(0, 5).map((entry) => entry.name || entry.id).join(', ')}{noSalary.length > 5 ? ` and ${noSalary.length - 5} more` : ''}, and this month cannot be closed until each has a salary or is marked as not paid.</Notice></div>
                    ) : null}
                    {lockedPosts.length ? <div className='ux-message'><Notice title='This month is closed in the accounts'>{lockedPosts[0].locked} Pay slips can be read and printed, and not changed.</Notice></div> : null}
                    <div className='ux-stats'>
                        <Stat label='Gross pay' loading={!own} value={money(sumOf(lines, 'gross'))} note={own ? `${figure(sumOf(lines, 'days'))} days worked` : undefined} />
                        <Stat label='Deductions' loading={!own} value={money(sumOf(lines, 'deductions'))} note={own ? (staffDebt ? 'Debts, shortages and penalties' : 'Penalties and what last month left') : undefined} />
                        <Stat label='Net pay' loading={!own} value={money(sumOf(lines, 'net'))} note={own ? `${peopleText(lines.filter((entry) => entry.net > 0).length)} to pay` : undefined} />
                        <Stat label='In the accounts' loading={!own} value={money(own?.accounts?.gross)} note={own ? (Math.abs(apart) < 0.01 ? 'The same as the gross pay' : `${money(Math.abs(apart))} ${apart > 0 ? 'less' : 'more'} than here, until every slip is saved`) : undefined} />
                        <Stat label='Pay slips saved' loading={!own} value={`${saved} of ${lines.length}`} note={own && without.length ? `${peopleText(without.length)} without attendance` : undefined} />
                    </div>
                    <Tabs
                        label='Which pay slips'
                        items={[...Object.entries(VIEWS).map(([key, [label, test]]) => ({ key, label: `${label} (${lines.filter(test).length})` })), { key: 'without', label: `No attendance (${without.length})` }]}
                        value={view}
                        onChange={setView}
                    />
                    <div className='ux-toolbar'>
                        <SearchBox label='Search by name, ID, position or bank' value={query} onChange={(event) => setQuery(event.target.value)} />
                        {view === 'without' ? null : <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> Filters</Button>}
                        <SortSelect label='Sort people' columns={view === 'without' ? WITHOUT_COLUMNS : COLUMNS} sort={sort} onSort={setSort} />
                        {narrowed ? <Button variant='quiet' onClick={() => { setFilters(NO_FILTERS); setQuery('') }}>Clear</Button> : null}
                        <span className='ux-count' role='status'>{peopleText(view === 'without' ? withoutRows.length : rows.length)}{narrowed && view !== 'without' && rows.length ? `, ${money(sumOf(rows, 'net'))} net` : ''}</span>
                    </div>
                    {filtersOpen && view !== 'without' ? (
                        <div className='ux-filters'>
                            {choice('department', 'Department', listOf('department', 'Any department'))}
                            {choice('position', 'Position', listOf('position', 'Any position'))}
                            {choice('bank', 'Bank', [...listOf('bankName', 'Any bank'), ['none', 'No account number']])}
                            {choice('status', 'Employment', [['', 'Everyone'], ['working', 'Working now'], ['left', 'Dismissed']])}
                            {many ? choice('post', 'Attendance', [['', 'All of the month\'s'], ...own.posts.map((post) => [String(post.no), `${post.documentNo || `No. ${post.no}`} (${post.people})`])]) : null}
                        </div>
                    ) : null}
                    <Card flush>
                        {!own && failed ? <LoadFailed onRetry={() => { setFailed(''); loadMonth() }}>{failed}</LoadFailed>
                            : !own ? <Loading label={`Loading ${monthText(month)}`} rows={6} />
                                : view === 'without' ? (
                                    !withoutRows.length ? <Empty title={query ? 'Nothing matches' : 'Everyone working that month has attendance'} /> : (
                                        <Paged rows={withoutRows} label='people' keepAs='without' resetKey={`${period}|${query}`}>{(shown) => (
                                            <table className='ux-table'>
                                                <thead><tr>{WITHOUT_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}</tr></thead>
                                                <tbody>
                                                    {shown.map((person) => {
                                                        const open = linkTo('employees', { person: person.id }, 'Payroll')
                                                        return (
                                                            <tr key={person.id} className={open ? 'is-link' : undefined} onClick={open}>
                                                                <td data-label='ID' className='ux-id'>{person.id}</td>
                                                                <td><div className='ux-person'><Avatar name={person.name} photo={photoOf(person)} />{open ? <button type='button' className='ux-row-button' title='Open their employee record'>{person.name || 'Unnamed'}</button> : <span>{person.name || 'Unnamed'}</span>}</div></td>
                                                                <td data-label='Department'>{person.department || '-'}</td>
                                                                <td data-label='Position'>{person.position || '-'}</td>
                                                                <td data-label='Hired' className='ux-date'>{showDate(person.hiredDate) || '-'}</td>
                                                            </tr>
                                                        )
                                                    })}
                                                </tbody>
                                            </table>
                                        )}</Paged>
                                    )
                                ) : !rows.length ? <Empty title={narrowed ? 'Nothing matches' : view === 'todo' ? 'Every pay slip is saved' : view === 'look' ? 'Nothing needs a look' : 'No pay slips here'}>{narrowed ? 'Try another word or fewer filters, or look under another tab.' : null}</Empty> : (
                                    <Paged rows={rows} label='pay slips' keepAs='list' resetKey={`${period}|${view}|${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(shown) => (
                                        <table className='ux-table'>
                                            <thead><tr>{COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}<th className='is-end' aria-label='Edit or print' /></tr></thead>
                                            <tbody>
                                                {shown.map((entry) => (
                                                    <tr key={entry.key} className={`is-link${openKey === entry.key ? ' is-selected' : ''}`} onClick={() => { setSide('slip'); setOpenKey(entry.key) }}>
                                                        <td data-label='ID' className='ux-id'>{entry.id}</td>
                                                        <td>
                                                            <div className='ux-person'>
                                                                <Avatar name={entry.name} photo={photoOf(entry)} />
                                                                <div><button type='button' className='ux-row-button'>{entry.name || 'Unnamed'}</button>{worries(entry).length ? <small className='pay-worry'>{worries(entry).map(({ text }) => text).join('. ')}</small> : null}{many ? <small className='ux-note'>{entry.documentNo || `No. ${entry.no}`}</small> : null}</div>
                                                            </div>
                                                        </td>
                                                        <td data-label='Department'>{entry.department || '-'}</td>
                                                        <td data-label='Position'>{entry.position || '-'}</td>
                                                        <td data-label='Days worked'>{figure(entry.days)} of {figure(entry.expected)}</td>
                                                        <td data-label='Pay for days'>{money(entry.pay)}</td>
                                                        <td data-label='Additions'>{money(entry.additions)}</td>
                                                        <td data-label='Deductions'>{money(entry.deductions)}</td>
                                                        <td data-label='Net pay'><b>{money(entry.net)}</b></td>
                                                        <td data-label='Pay slip'>{entry.saved ? <Tag tone='good'>Saved</Tag> : <Tag>Not saved</Tag>}</td>
                                                        <td className='is-end'>
                                                            <div className='pay-buttons'>
                                                                <Button small aria-label={`${worries(entry).length ? 'Fix' : 'Edit'} the pay of ${entry.name || entry.id}`}><IoCreateOutline /> {lockOf(entry) ? 'Open pay' : worries(entry).length ? 'Fix pay' : 'Edit pay'}</Button>
                                                                <Button small aria-label={`Print the pay slip of ${entry.name || entry.id}`} onClick={(event) => { event.stopPropagation(); setSlip(entry) }}><IoPrintOutline /> Print slip</Button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}</Paged>
                                )}
                    </Card>
                </>
            )}
            {line ? (
                <PayrollPanel
                    key={line.key}
                    ask={ask}
                    line={line}
                    side={side}
                    onSide={setSide}
                    locked={lockOf(line)}
                    maySetPay={maySetPay}
                    photoOf={photoOf}
                    openPerson={(entry) => linkTo('employees', { person: entry.id }, 'Payroll')}
                    openAttendance={linkTo('attendance', { no: line.no }, 'Payroll')}
                    next={next}
                    candidates={without}
                    onWorkOut={() => { setProblem(''); setAsking('workOut') }}
                    onFix={fix}
                    onSave={save}
                    onView={setSlip}
                    onNext={() => setOpenKey(next.key)}
                    onOpenMonth={openMonth}
                    onClose={() => setOpenKey(null)}
                />
            ) : null}
            {openKey && !own && !failed ? <SlideOver wide title={monthText(month)} subtitle='Opening the pay slip' onClose={() => setOpenKey(null)}><Loading label='Loading the pay slip' rows={8} /></SlideOver> : null}
            {slip ? (
                <PaySlip key={slip.key} line={slip} locked={lockOf(slip)} onSave={save} company={companyRecord} logoUrl={logoUrl} photoOf={photoLarge} notes={own?.notes || []} mayEditNotes={!!own?.mayEditNotes} onNotes={saveNotes} onExported={(entry) => ask('payroll/export', { ...monthOf(entry.period), what: 'slips', keys: [entry.key] })} onClose={() => setSlip(null)} />
            ) : null}
            {asking === 'export' ? <PayrollExport ask={ask} period={month} shown={rows} everything={lines} company={companyRecord} logoUrl={logoUrl} notes={own?.notes || []} photoOf={photoLarge} lockOf={lockOf} onSaveAll={() => { setProblem(''); setAsking('saveAll') }} onClose={() => setAsking('')} /> : null}
            {asking === 'months' ? (
                <SheetExport
                    title='Export the months'
                    file={new Date().toISOString().slice(0, 10)}
                    choices={[{ key: 'months', sheet: 'Payroll months', label: 'Months', note: `${countOf(monthRows.length, 'month', 'months')} with their gross pay, deductions and net pay.`, make: () => ({ columns: MONTH_COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : 'text' })), rows: monthRows.map((entry) => ({ ...entry, period: monthText(entry) })) }) }]}
                    onClose={() => setAsking('')}
                />
            ) : null}
            {asking === 'saveAll' || asking === 'workOut' ? (
                <Dialog
                    title={asking === 'saveAll' ? `Save ${countOf(unsaved.length, 'pay slip', 'pay slips')}?` : `Work out pay for ${monthText(month)}?`}
                    onClose={() => { if (!busy) setAsking('') }}
                    onSubmit={asking === 'saveAll' ? saveAll : workOut}
                    footer={<><Button disabled={busy} onClick={() => setAsking('')}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !(asking === 'saveAll' ? unsaved : needsPay).length}>{busy ? 'Saving...' : asking === 'saveAll' ? 'Save all' : 'Work out pay'}</Button></>}
                >
                    {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
                    {asking === 'saveAll'
                        ? <p>They are saved with the figures on screen: {money(sumOf(unsaved, 'gross'))} gross, {money(sumOf(unsaved, 'deductions'))} in deductions and {money(sumOf(unsaved, 'net'))} net. Anyone who needs a bonus or a penalty can still be changed after.{unsaved.some((entry) => entry.stock > 0) ? ' Stock shortages are not taken off this way. Open those people one at a time.' : ''}</p>
                        : <p>{peopleText(needsPay.length)} will get {money(sumOf(needsPay, 'fromSalary'))} in all, from the days worked and the salary on their record today. It goes into the accounts as salary cost for {monthText(month)}. Nothing else on their pay slips changes.</p>}
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(Payroll)
