import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import ProductDetailPage from './ProductDetailPage'
import IntegrationsPage from './IntegrationsPage'

const ctx = { storePath: () => {}, server: 'http://127.0.0.1:1', companyRecord: null, loadedCurPath: '' }
const at = (path, element) => render(
  <ContextProvider.Provider value={ctx}>
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path='/products/:slug' element={element} /><Route path='/integrations' element={element} /></Routes>
    </MemoryRouter>
  </ContextProvider.Provider>,
)

beforeAll(() => {
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
  window.scrollTo = () => {}
  global.fetch = () => Promise.resolve({ json: () => Promise.resolve({}) })
})

test('the Business Central connector page renders with its ERP claims', () => {
  at('/products/business-central', <ProductDetailPage />)
  expect(screen.getAllByText(/Microsoft Dynamics 365 Business Central/).length).toBeGreaterThan(0)
  expect(screen.getByText('Which ERP platforms can be connected?')).toBeTruthy()
  expect(document.title).toMatch(/Business Central/)
})

test('the integrations page leads with ERP reporting', () => {
  at('/integrations', <IntegrationsPage />)
  expect(screen.getByText('Already running an ERP? Report on it here')).toBeTruthy()
  expect(screen.getAllByText('Microsoft Dynamics 365 Business Central').length).toBeGreaterThan(0)
  expect(document.title).toMatch(/ERP reporting/)
})
