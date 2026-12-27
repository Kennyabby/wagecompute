import { MdOutlinePointOfSale, MdOutlineInventory2, MdOutlinePeopleAlt, MdOutlineAccountBalance } from 'react-icons/md'
import '../Shared/ui/kit.css'
import './Sign.css'

// What the platform covers, shown beside every workspace sign-in style page.
// Kept to what the product actually does, so the panel reads as a summary
// and not a pitch.
const POINTS = [
  [MdOutlinePointOfSale, 'Point of sale', 'Orders, sessions and cash counts, and selling on when the connection drops.'],
  [MdOutlineInventory2, 'Stock and purchasing', 'Items move as they are sold, received or adjusted, in the units you trade in.'],
  [MdOutlinePeopleAlt, 'People and payroll', 'Employees, attendance, pay slips and approvals.'],
  [MdOutlineAccountBalance, 'Accounts', 'Entries post to your chart of accounts as they happen.'],
]

/**
 * The option B sign-in layout: the form on white, a cream panel beside it.
 * logo: image source; onLogo: where the logo goes (usually the home page).
 * wide: a roomier form column, for pages with more fields than a sign-in.
 */
const SignShell = ({ logo, logoAlt = 'Enterprise Compute', onLogo, wide = false, statement, note, children }) => (
  <div className='ux sign'>
    <div className={`sign-form ${wide ? 'is-wide' : ''}`}>
      <button type='button' className='sign-logo' onClick={onLogo} aria-label='Enterprise Compute home'>
        <img src={logo} alt='' />{logoAlt}
      </button>
      {children}
    </div>
    <aside className='sign-aside'>
      {/* The workspace's own logo, large, so staff can see at a glance that
          they are signing in to the right company. */}
      <div className='sign-aside-logo'><img src={logo} alt={logoAlt} /></div>
      <div className='sign-aside-copy' aria-hidden='true'>
      <ul className='sign-points'>
        {POINTS.map(([Icon, title, text]) => (
          <li key={title}><Icon /><span><strong>{title}</strong>{text}</span></li>
        ))}
      </ul>
      <div className='sign-statement'>
        <b>{statement || 'Sales, stock, people and accounts in one place.'}</b>
        <p>{note || 'Your data stays in your own workspace.'}</p>
      </div>
      </div>
    </aside>
  </div>
)

export default SignShell
