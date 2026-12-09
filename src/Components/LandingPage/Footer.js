/* ============================================================================
   Global site footer.
   ----------------------------------------------------------------------------
   Follows sap.com's footer structure: a brand column, four navigation
   columns, social links, then a separate legal/site-information row and a
   back-to-top control. The link tree lives in content/navigation.js.
   ========================================================================= */

import { useNavigate } from 'react-router-dom'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { FOOTER_COLUMNS, FOOTER_LEGAL } from './content/navigation'
import { usePlatformCompany, registrationLine } from '../../Resources/platformCompany'
import { SocialLinks } from './ContactDetails'
import './ContactDetails.css'
import { Container, Chevron } from './ds/DS'
import { smoothScrollToId, smoothScrollToTop } from './ds/motion'
import './ds/ds.css'
import './ds/chrome.css'

// Contacts, social pages and registration numbers come from the Central
// Admin's Company details (Resources/platformCompany.js); only what is set
// there is shown.
const Footer = () => {
  const navigate = useNavigate()
  const company = usePlatformCompany()
  const registration = registrationLine(company)

  const go = (to) => {
    const [, hash] = to.split('#')
    navigate(to)
    if (hash) setTimeout(() => smoothScrollToId(hash), 180)
    else window.scrollTo(0, 0)
  }

  return (
    <footer className="ds-footer ds-on-deep">
      <Container>
        <div className="ds-footer-grid">
          <div className="ds-footer-brand">
            <button type="button" className="ds-brand" onClick={() => go('/')} aria-label={`${company.platformName}, home`}>
              <img src={applogo} alt="" />
              <span>{company.platformName}</span>
            </button>
            <p>
              One platform for operations, people and accounting, with a real double-entry
              ledger underneath and an assistant that can read it. Unlimited users, priced
              per module, built to keep working offline.
            </p>
            <div className="ds-footer-contact">
              {company.supportEmail && <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>}
              {company.supportPhone && <a href={`tel:${String(company.supportPhone).replace(/[^0-9+]/g, '')}`}>{company.supportPhone}</a>}
              {company.whatsappLink && <a href={company.whatsappLink} target="_blank" rel="noopener noreferrer">{`WhatsApp ${company.whatsapp}`}</a>}
              {company.address && <span>{company.address}</span>}
            </div>
            <SocialLinks company={company} className="ds-footer-social" />
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav className="ds-footer-col" key={column.title} aria-label={column.title}>
              <h4>{column.title}</h4>
              {column.links.map((link) => (
                <button type="button" key={link.name} onClick={() => go(link.to)}>
                  {link.name}
                </button>
              ))}
            </nav>
          ))}
        </div>

        <div className="ds-footer-legal">
          <span className="ds-footer-copy">
            {`© ${new Date().getFullYear()} ${company.businessName}. All rights reserved. ${company.platformName} is a product of ${company.businessName}.`}
            {registration && <span className="ds-footer-reg">{` ${registration}`}</span>}
          </span>
          <div className="ds-footer-legal-links">
            {FOOTER_LEGAL.map((link) => (
              <button type="button" key={link.name} onClick={() => go(link.to)}>
                {link.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ds-backtotop"
            onClick={smoothScrollToTop}
          >
            Back to top
            <Chevron dir="up" />
          </button>
        </div>
      </Container>
    </footer>
  )
}

export default Footer
