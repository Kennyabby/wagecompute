// How VAT is worked out on any line. The server runs the same code
// (wageserver/UserModule/Vat/vatRules.js), and the part between the SHARED
// markers must stay identical in both files. The reasons are written there.

// ---- SHARED START ----
const round2 = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : 0;
};
const VAT_TYPES = ['inclusive', 'exclusive', 'zero', 'exempt'];
const VAT_LABELS = {
  inclusive: 'VAT inclusive (the price already has VAT in it)',
  exclusive: 'VAT exclusive (VAT is added to the price)',
  zero: 'Zero rated (0% VAT)',
  exempt: 'Exempt (no VAT)',
};
const VAT_SHORT = { inclusive: 'VAT inclusive', exclusive: 'VAT exclusive', zero: 'Zero rated', exempt: 'Exempt' };

// Income and cost that come from no product. Each can be set on the VAT page.
// The starting answers are what the Act says of each: renting out land and
// buildings is exempt (s.185), tuition and medical services are zero rated
// (s.186). An expense carries no VAT until its form says it does, because VAT
// is claimed only where the supplier charged it.
const VAT_AREAS = [
  { key: 'invoices', side: 'sale', label: 'Invoice lines with no product', usual: 'inclusive' },
  { key: 'accommodations', side: 'sale', label: 'Rooms and stays', usual: 'inclusive', module: 'accommodations' },
  { key: 'rentals', side: 'sale', label: 'Rentals of space', usual: 'exempt', module: 'rentals' },
  { key: 'folios', side: 'sale', label: 'Charges typed on a folio', usual: 'inclusive', module: 'folios' },
  { key: 'recurring', side: 'sale', label: 'Recurring bills', usual: 'inclusive', module: 'recurring-billing' },
  { key: 'projects', side: 'sale', label: 'Project work', usual: 'inclusive', module: 'projects' },
  { key: 'sites', side: 'sale', label: 'Site certificates', usual: 'inclusive', module: 'sites' },
  { key: 'fleet', side: 'sale', label: 'Haulage and trips', usual: 'inclusive', module: 'fleet' },
  { key: 'school', side: 'sale', label: 'School fees', usual: 'zero', module: 'school' },
  { key: 'clinic', side: 'sale', label: 'Medical services', usual: 'zero', module: 'clinic' },
  { key: 'bills', side: 'purchase', label: 'Vendor bills, where the account has no choice', usual: 'inclusive' },
  { key: 'expenses', side: 'purchase', label: 'Expenses, where the account has no choice', usual: 'exempt' },
];
const STANDARD = { code: 'standard', name: 'Standard rate', rate: 7.5 };

/** The saved settings with every gap filled. VAT is off until an admin turns it on. */
const vatSettingsOf = (doc) => {
  const saved = doc && typeof doc === 'object' ? doc : {};
  const rates = (Array.isArray(saved.rates) ? saved.rates : []).filter((r) => r && r.code && Number.isFinite(Number(r.rate)));
  const areas = {};
  VAT_AREAS.forEach((area) => { const asked = saved.areas && saved.areas[area.key]; areas[area.key] = VAT_TYPES.includes(asked) ? asked : area.usual; });
  const share = Number(saved.claimShare);
  return {
    enabled: saved.enabled === true,
    startsOn: /^\d{4}-\d{2}-\d{2}$/.test(String(saved.startsOn || '')) ? saved.startsOn : '',
    taxId: String(saved.taxId || ''),
    registrationNo: String(saved.registrationNo || ''),
    rates: rates.some((r) => r.code === STANDARD.code) ? rates : [STANDARD, ...rates],
    areas,
    claimInput: saved.claimInput !== false,
    claimShare: Number.isFinite(share) && share >= 0 && share <= 100 ? share : 100,
    accounts: saved.accounts && typeof saved.accounts === 'object' ? saved.accounts : {},
  };
};

/** Whether VAT is worked out on something dated this day. */
const vatRuns = (settings, day) => !!settings && settings.enabled === true && (!settings.startsOn || !day || String(day).slice(0, 10) >= settings.startsOn);

const rateOf = (settings, code) => {
  const rates = (settings && settings.rates) || [STANDARD];
  const found = rates.find((r) => r.code === code) || rates.find((r) => r.code === STANDARD.code) || STANDARD;
  return Number(found.rate) || 0;
};

/**
 * { type, rate } for one line. A product that is exempt or zero rated stays
 * so whoever buys it, and a customer or vendor who is exempt or zero rated
 * makes the line so. Otherwise the customer's or vendor's own choice of
 * inclusive or exclusive comes before the product's. Products saved before
 * VAT was set up are inclusive at the standard rate.
 */
const vatChoice = ({ product = null, partner = null, area = '', side = 'sale', settings }) => {
  const own = product
    ? (side === 'purchase' ? product.purchaseVatType || product.vatType : product.vatType)
    : settings && settings.areas && settings.areas[area];
  const mine = VAT_TYPES.includes(own) ? own : 'inclusive';
  const theirs = partner && VAT_TYPES.includes(partner.vatType) ? partner.vatType : '';
  let type = mine;
  if (mine === 'exempt' || theirs === 'exempt') type = 'exempt';
  else if (mine === 'zero' || theirs === 'zero') type = 'zero';
  else if (theirs) type = theirs;
  return { type, rate: type === 'zero' || type === 'exempt' ? 0 : rateOf(settings, product && product.vatCode) };
};

/** { net, tax, gross } of an amount as it was typed or priced. */
const vatOn = (amount, type, rate) => {
  const value = round2(amount);
  const percent = Number(rate) || 0;
  if (type === 'inclusive' && percent) { const tax = round2((value * percent) / (100 + percent)); return { net: round2(value - tax), tax, gross: value }; }
  if (type === 'exclusive' && percent) { const tax = round2((value * percent) / 100); return { net: value, tax, gross: round2(value + tax) }; }
  return { net: value, tax: 0, gross: value };
};

/** Lines of { type, rate, net, tax } brought together by kind and rate. Inclusive and exclusive differ only in how the price was typed, so both report as standard. */
const vatSummary = (lines) => {
  const byKind = new Map();
  (lines || []).forEach((line) => {
    if (!line) return;
    const kind = line.type === 'zero' || line.type === 'exempt' ? line.type : 'standard';
    const rate = Number(line.rate) || 0;
    const key = `${kind}|${rate}`;
    const had = byKind.get(key) || { type: kind, rate, net: 0, tax: 0 };
    byKind.set(key, { ...had, net: round2(had.net + Number(line.net || 0)), tax: round2(had.tax + Number(line.tax || 0)) });
  });
  return [...byKind.values()];
};

/**
 * What a till multiplies a product's price by. Prices at a till are what the
 * customer pays, so a VAT exclusive product shows and sells with its VAT
 * added, and everything after that reads the price as inclusive.
 */
const tillFactor = (product, settings, day) => {
  if (!vatRuns(settings, day)) return 1;
  const { type, rate } = vatChoice({ product, settings });
  return type === 'exclusive' ? 1 + rate / 100 : 1;
};
const withTillPrice = (product, settings, day) => {
  const factor = tillFactor(product, settings, day);
  if (factor === 1) return product;
  const up = (value) => (value === '' || value === null || value === undefined ? value : round2(Number(value) * factor));
  return { ...product, salesPrice: up(product.salesPrice), vipPrice: up(product.vipPrice), shortRestPrice: up(product.shortRestPrice), vatFactor: factor };
};

/** VAT inside a till order: { net, tax, lines, items }, items in the order given. total: what the order came to. */
const vatInOrder = ({ items, total, vip = false, productOf, settings }) => {
  const rows = (Array.isArray(items) ? items : []).map((item) => {
    const price = Number(vip ? item.vipPrice || item.salesPrice : item.salesPrice) || 0;
    const value = Math.max(0, price * (Number(item.quantity) || 0) - Math.max(0, Number(item.promoDiscount) || 0));
    const { type, rate } = vatChoice({ product: productOf(item) || {}, settings });
    return { type, rate, value };
  });
  const whole = rows.reduce((sum, row) => sum + row.value, 0);
  // A discount on the whole order comes off every line alike.
  const scale = whole > 0 ? Number(total) / whole : 0;
  const worked = rows.map((row) => ({ type: row.type, rate: row.rate, ...vatOn(row.value * scale, row.type === 'exclusive' ? 'inclusive' : row.type, row.rate) }));
  const lines = vatSummary(worked);
  const tax = round2(lines.reduce((sum, line) => sum + line.tax, 0));
  // What rounding each line leaves stays with the largest kind, so the net
  // and the VAT always add up to what was paid.
  const net = round2(Number(total) - tax);
  const off = round2(net - lines.reduce((sum, line) => sum + line.net, 0));
  if (off && lines.length) [...lines].sort((a, b) => b.net - a.net)[0].net += off;
  lines.forEach((line) => { line.net = round2(line.net); });
  return { net, tax, lines, items: worked };
};

/** The days a month's return (21st) and the VAT withheld from suppliers (14th) are due, both in the month after. */
const vatDueDays = (month) => {
  const [year, number] = String(month).split('-').map(Number);
  const next = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
  return { returnDue: `${next}-21`, withheldDue: `${next}-14` };
};
// ---- SHARED END ----

export { round2, VAT_TYPES, VAT_LABELS, VAT_SHORT, VAT_AREAS, STANDARD, vatSettingsOf, vatRuns, rateOf, vatChoice, vatOn, vatSummary, tillFactor, withTillPrice, vatInOrder, vatDueDays }
