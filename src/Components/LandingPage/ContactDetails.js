import { FaXTwitter, FaLinkedinIn, FaYoutube, FaFacebookF, FaInstagram, FaTiktok, FaWhatsapp } from 'react-icons/fa6'
import { HiOutlineEnvelope, HiOutlinePhone, HiOutlineMapPin } from 'react-icons/hi2'
import { usePlatformCompany, registrationLine } from '../../Resources/platformCompany'
import './ContactDetails.css'

export const SOCIAL_META = {
  facebook: { icon: FaFacebookF, label: 'Facebook' },
  instagram: { icon: FaInstagram, label: 'Instagram' },
  x: { icon: FaXTwitter, label: 'X' },
  linkedin: { icon: FaLinkedinIn, label: 'LinkedIn' },
  youtube: { icon: FaYoutube, label: 'YouTube' },
  tiktok: { icon: FaTiktok, label: 'TikTok' },
}

/** The social pages set in Company details, as icon links. */
export const SocialLinks = ({ company, className = '' }) => {
  const entries = Object.entries(company.socials || {}).filter(([key, href]) => SOCIAL_META[key] && href)
  if (!entries.length) return null
  return (
    <div className={className}>
      {entries.map(([key, href]) => {
        const { icon: Icon, label } = SOCIAL_META[key]
        return (
          <a key={key} href={href} aria-label={`${company.businessName} on ${label}`} target="_blank" rel="noopener noreferrer">
            <Icon aria-hidden="true" />
          </a>
        )
      })}
    </div>
  )
}

// The ways to reach the platform directly: support email, phone, WhatsApp,
// address and social pages, from the Central Admin's Company details. Only
// what is filled in there is shown.
const ContactDetails = ({ title = 'Reach us directly', compact = false }) => {
  const company = usePlatformCompany()
  const tel = String(company.supportPhone || '').replace(/[^0-9+]/g, '')
  const registration = registrationLine(company)
  return (
    <div className={`contact-details ${compact ? 'compact' : ''}`}>
      {title && <h3>{title}</h3>}
      <ul>
        {company.supportEmail && (
          <li><HiOutlineEnvelope aria-hidden="true" /><span>Support email</span><a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a></li>
        )}
        {company.supportPhone && (
          <li><HiOutlinePhone aria-hidden="true" /><span>Phone</span><a href={`tel:${tel}`}>{company.supportPhone}</a></li>
        )}
        {company.whatsappLink && (
          <li><FaWhatsapp aria-hidden="true" /><span>WhatsApp</span><a href={company.whatsappLink} target="_blank" rel="noopener noreferrer">{company.whatsapp}</a></li>
        )}
        {company.address && (
          <li><HiOutlineMapPin aria-hidden="true" /><span>Office</span><em>{company.address}</em></li>
        )}
      </ul>
      <SocialLinks company={company} className="contact-details-social" />
      {registration && <p className="contact-details-reg">{`${company.businessName} | ${registration}`}</p>}
    </div>
  )
}

export default ContactDetails
