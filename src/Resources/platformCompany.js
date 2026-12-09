import { useContext, useEffect, useState } from 'react'
import ContextProvider from './ContextProvider'

// The platform's own public company details, set in the Central Admin
// (Company details): RC number, TIN, address, support email and phone,
// WhatsApp and social pages. Read from wageserver /public/platform/company,
// once per page load, and shared by the footer, the contact and help pages
// and the expired screen. Until it answers (or if it cannot), the values the
// site showed before stand in, so nothing appears blank.

// businessName is the legal company; platformName is the product it runs.
export const COMPANY_FALLBACK = {
  businessName: 'Enterprise Compute Limited',
  platformName: 'Enterprise Compute Central',
  rcNumber: '',
  taxId: '',
  address: 'Lagos, Nigeria',
  supportEmail: 'support@epxcentral.com',
  supportPhone: '',
  whatsapp: '',
  whatsappLink: '',
  socials: {},
}

let pending = null
let loaded = null

const load = (server) => {
  if (loaded) return Promise.resolve(loaded)
  if (!pending) {
    // Started inside a promise so a failure of any kind lands in the catch
    // below and the page keeps the fallback, never an error.
    pending = Promise.resolve()
      .then(() => fetch(`${server}/public/platform/company`, { credentials: 'include' }))
      .then((res) => res.json())
      .then((data) => {
        loaded = data?.ok && data.company ? { ...COMPANY_FALLBACK, ...data.company } : COMPANY_FALLBACK
        return loaded
      })
      .catch(() => {
        pending = null
        return COMPANY_FALLBACK
      })
  }
  return pending
}

export const usePlatformCompany = () => {
  const { server } = useContext(ContextProvider) || {}
  const [company, setCompany] = useState(loaded || COMPANY_FALLBACK)
  useEffect(() => {
    if (!server) return undefined
    let alive = true
    load(server).then((value) => { if (alive) setCompany(value) })
    return () => { alive = false }
  }, [server])
  return company
}

/** "RC 123456 | TIN 12345678-0001", or '' when neither is set. */
export const registrationLine = (company) => [
  company.rcNumber ? `RC ${company.rcNumber}` : '',
  company.taxId ? `TIN ${company.taxId}` : '',
].filter(Boolean).join(' | ')
