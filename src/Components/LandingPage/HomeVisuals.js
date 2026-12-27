/* Small drawn copies of real screens for the home page.

   A photograph of people in an office says nothing about what the product
   does. These show the thing a visitor is being asked to believe: a sale
   turning into ledger lines, a till that carries on offline, a stock figure
   that explains itself. They are built in HTML so the text stays sharp,
   translates, and never goes out of date with a screenshot.

   Every figure here is an example, and each panel says so. The arithmetic
   is kept correct, because anyone who checks it should find that it adds up. */

const Naira = ({ v }) => <>{'\u20a6'}{Number(v).toLocaleString('en-NG')}</>

const Frame = ({ title, meta, children, foot }) => (
  <div className='hv-frame' aria-hidden='true'>
    <div className='hv-top'>
      <span className='hv-dot' />
      <strong>{title}</strong>
      <span className='hv-meta'>{meta}</span>
      <span className='hv-example'>Example</span>
    </div>
    <div className='hv-body'>{children}</div>
    {foot && <div className='hv-foot'>{foot}</div>}
  </div>
)

const LedgerVisual = () => (
  <Frame title='Sale S-10482' meta='Till 2 · Ada (1004) · 10:42' foot={<><span className='hv-ok'>Balanced</span> Posted to the ledger as the sale closed</>}>
    <table className='hv-table'>
      <tbody>
        <tr><td>Rice 5kg × 2</td><td className='num'><Naira v={29000} /></td></tr>
        <tr><td>Vegetable oil 3L</td><td className='num'><Naira v={3400} /></td></tr>
        <tr className='hv-total'><td>Paid by transfer</td><td className='num'><Naira v={32400} /></td></tr>
      </tbody>
    </table>
    <div className='hv-label'>Journal lines written for this sale</div>
    <table className='hv-table is-lined'>
      <thead><tr><th>Account</th><th className='num'>Debit</th><th className='num'>Credit</th></tr></thead>
      <tbody>
        <tr><td>Bank, Moniepoint</td><td className='num'><Naira v={32400} /></td><td /></tr>
        <tr><td>Sales revenue</td><td /><td className='num'><Naira v={32400} /></td></tr>
        <tr><td>Cost of goods sold</td><td className='num'><Naira v={24100} /></td><td /></tr>
        <tr><td>Inventory, Ikeja store</td><td /><td className='num'><Naira v={24100} /></td></tr>
      </tbody>
    </table>
  </Frame>
)

const OfflineVisual = () => (
  <Frame title='Till 2, Ikeja store' meta={<span className='hv-warn'>No connection since 14:05</span>} foot={<>When the line returns, each sale is sent once, even if the send is retried.</>}>
    <div className='hv-banner'>Selling continues. Sales are kept on this till until the connection is back.</div>
    <ul className='hv-rows'>
      <li><span>S-10511 · 3 items</span><span className='num'><Naira v={12800} /></span><span className='hv-tag is-wait'>Waiting to send</span></li>
      <li><span>S-10512 · 1 item</span><span className='num'><Naira v={2500} /></span><span className='hv-tag is-wait'>Waiting to send</span></li>
      <li><span>S-10513 · 6 items</span><span className='num'><Naira v={41750} /></span><span className='hv-tag is-wait'>Waiting to send</span></li>
      <li><span>S-10510 · 2 items</span><span className='num'><Naira v={7300} /></span><span className='hv-tag is-done'>Sent 14:04</span></li>
    </ul>
    <div className='hv-label'>Stock on this till is reduced as each sale completes</div>
  </Frame>
)

const StockVisual = () => (
  <Frame title='Rice 5kg' meta='Ikeja store' foot={<>Count on 23 Dec found <b>182</b> against <b>184</b> expected. The gap is checked line by line against the movements above.</>}>
    <table className='hv-table is-lined'>
      <thead><tr><th>Movement</th><th>By</th><th className='num'>Qty</th><th className='num'>Holding</th></tr></thead>
      <tbody>
        <tr><td>Opening position</td><td /><td /><td className='num'>20</td></tr>
        <tr><td>Received on PO-221</td><td>Musa (1009)</td><td className='num'>+200</td><td className='num'>220</td></tr>
        <tr><td>Sold, 24 sales</td><td>Tills 1 and 2</td><td className='num'>-24</td><td className='num'>196</td></tr>
        <tr><td>Transfer to Lekki</td><td>Musa (1009)</td><td className='num'>-10</td><td className='num'>186</td></tr>
        <tr><td>Adjustment: damaged bag</td><td>Tunde (1007)</td><td className='num'>-2</td><td className='num'>184</td></tr>
      </tbody>
    </table>
  </Frame>
)

const MODULES = [
  ['Dashboard', 'free'], ['Settings', 'free'], ['Employees', 'free'], ['Attendance', 'free'],
  ['Point of sale', 'on'], ['Inventory', 'on'], ['Payroll', 'off'], ['Journals', 'off'],
]

const PricingVisual = () => (
  <Frame title='Choose your modules' meta='Unlimited users' foot={<>2 priced modules chosen. Add or remove any of them later.</>}>
    <ul className='hv-modules'>
      {MODULES.map(([name, state]) => (
        <li key={name} className={`is-${state}`}>
          <span className='hv-switch' />
          <span>{name}</span>
          {state === 'free' ? <span className='hv-tag is-done'>Free</span> : <span className='hv-tag'>Priced</span>}
        </li>
      ))}
    </ul>
  </Frame>
)

export const HERO_VISUALS = {
  ledger: LedgerVisual,
  offline: OfflineVisual,
  stock: StockVisual,
  pricing: PricingVisual,
}

/* Epsilon's answer cites what it used, and a change waits for a person. The
   panel shows both, because those are the two claims the section makes. */
export const EpsilonVisual = () => (
  <div className='hv-chat' aria-hidden='true'>
    <div className='hv-msg is-user'>Why is gross margin down at Lekki this week?</div>
    <div className='hv-msg'>
      <p>Margin fell from 24% to 19%. Most of the drop is Rice 5kg: its cost rose on <u>PO-231</u> on 18 Dec, and the selling price stayed at <Naira v={14500} />. <u>412 sales</u> have gone through since at the old price.</p>
      <div className='hv-propose'>
        <div><strong>Proposed change</strong><span>Rice 5kg to <Naira v={16200} /> at Lekki</span></div>
        <span className='hv-tag is-wait'>Needs Kemi (1002) to approve</span>
      </div>
    </div>
    <span className='hv-example'>Example</span>
  </div>
)
