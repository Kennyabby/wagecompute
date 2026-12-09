import { render, screen, fireEvent } from '@testing-library/react'
import RenewalModulesPicker, { renewalMonthlyNaira, modulesChanged } from './RenewalModulesPicker'

const quote = {
  monthlyNaira: 22000,
  currentModules: ['pos', 'sales', 'inventory'],
  flatPlan: null,
  modules: [
    { key: 'inventory', name: 'Inventory', deps: [], priceNaira: 10000 },
    { key: 'sales', name: 'Sales', deps: ['inventory'], priceNaira: 5000 },
    { key: 'pos', name: 'POS', deps: ['sales', 'inventory'], priceNaira: 7000 },
    { key: 'assets', name: 'Assets', deps: [], priceNaira: 3000 },
  ],
}

test('prices the selection module by module', () => {
  expect(renewalMonthlyNaira(quote, quote.currentModules)).toBe(22000)
  expect(renewalMonthlyNaira(quote, ['inventory'])).toBe(10000)
  expect(modulesChanged(quote, ['inventory'])).toBe(true)
})

test('a tenant with no modules set keeps its flat plan while it keeps everything', () => {
  const flat = { ...quote, flatPlan: { name: 'Standard', amountNaira: 92000 } }
  expect(renewalMonthlyNaira(flat, ['inventory', 'sales', 'pos'])).toBe(92000)
  expect(renewalMonthlyNaira(flat, ['inventory'])).toBe(10000)
})

test('locks modules POS needs and says why', () => {
  const onChange = jest.fn()
  render(<RenewalModulesPicker quote={quote} selected={quote.currentModules} onChange={onChange} />)
  expect(screen.getByRole('checkbox', { name: /^Sales/ })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: /^Inventory/ })).toBeDisabled()
  expect(screen.getByText('Needed by POS')).toBeInTheDocument()
  expect(screen.getByText('Needed by POS, Sales')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: /^POS/ }))
  expect(onChange).toHaveBeenCalledWith(['sales', 'inventory'])
})

test('says what a change does once paid', () => {
  render(<RenewalModulesPicker quote={quote} selected={['inventory', 'assets']} onChange={() => {}} />)
  expect(screen.getByText(/Switched off once this payment is confirmed: POS, Sales\. Added once this payment is confirmed: Assets\./)).toBeInTheDocument()
})
