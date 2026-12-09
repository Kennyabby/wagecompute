import { render, screen, fireEvent, within } from '@testing-library/react'
import MonthsPicker from './MonthsPicker'

test('offers 1 to 12 months and reports the choice', () => {
    const onChange = jest.fn()
    render(<MonthsPicker months={1} onChange={onChange} />)
    const select = screen.getByRole('combobox')
    expect(within(select).getAllByRole('option')).toHaveLength(12)
    fireEvent.change(select, { target: { value: '6' } })
    expect(onChange).toHaveBeenCalledWith(6)
})

test('totals the months and shows the VAT an invoice adds', () => {
    render(<MonthsPicker months={3} onChange={() => {}} monthlyNaira={22000} vatRatePercent={7.5} />)
    expect(screen.getByText('₦66,000.00')).toBeTruthy()
    expect(screen.getByText(/adds 7.5% VAT \(₦4,950.00\), ₦70,950.00 in all/)).toBeTruthy()
})

test('no price known: no total shown', () => {
    render(<MonthsPicker months={2} onChange={() => {}} />)
    expect(screen.queryByText(/a month/)).toBeNull()
})
