// src/Resources/pricingEngine.js
//
// How a price is worked out from price lists and promotions, the same code
// the server runs (wageserver UserModule/PriceLists/pricingEngine.js) when an
// order is paid. Keep the part between the SHARED markers identical in both;
// the server test compares them.
/* eslint-disable */

// ---- SHARED START ----
const round2 = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : 0;
};
const lowerOf = (value) => String(value || '').trim().toLowerCase();

/** The product's own price at a sales point. A VIP point sells at the VIP price when there is one, as the till always has. */
const basePriceOf = (product, salesPoint) => {
  const vip = lowerOf(salesPoint) === 'vip' && Number(product && product.vipPrice) > 0;
  return round2(vip ? product.vipPrice : (product && product.salesPrice));
};

/** Whether a dated record runs on a day (YYYY-MM-DD). Empty dates mean open-ended. */
const runsOn = (record, day) => (!record.startsOn || record.startsOn <= day) && (!record.endsOn || record.endsOn >= day);

/** The line for a quantity: the highest quantity break that the quantity reaches, the lower price on a tie. */
const lineForQuantity = (lines, productId, quantity) => {
  let best = null;
  (lines || []).forEach((line) => {
    if (line.productId !== productId) return;
    if (Number(line.minQty || 1) > Number(quantity || 0)) return;
    const reach = Number(line.minQty || 1);
    const bestReach = best ? Number(best.minQty || 1) : 0;
    if (!best || reach > bestReach || (reach === bestReach && Number(line.price) < Number(best.price))) best = line;
  });
  return best;
};

// Which kinds of list count first: a customer's own list, then their group's,
// then the sales point's, then the product's own price.
const SCOPE_ORDER = ['customer', 'group', 'salesPoint'];

const listApplies = (list, { channel, salesPoint, customerId, groups, day }) => {
  if (list.status && list.status !== 'active') return false;
  if (!runsOn(list, day)) return false;
  if (Array.isArray(list.channels) && list.channels.length && !list.channels.includes(channel)) return false;
  if (list.scope === 'customer') return !!customerId && (list.customerIds || []).includes(customerId);
  if (list.scope === 'group') return (list.groupIds || []).some((id) => (groups || []).includes(id));
  if (list.scope === 'salesPoint') return (list.salesPoints || []).some((name) => lowerOf(name) === lowerOf(salesPoint));
  return false;
};

/**
 * The list price for one product and quantity.
 * Returns { base, price, floor, listNo }: price is what it sells for before
 * promotions; floor is the lowest anyone may override it to (0 when the list
 * sets none); listNo is '' when the product's own price applies. Within one
 * kind of list the lowest price wins, so two overlapping lists never charge
 * the customer more.
 */
const listPriceFor = ({ product, quantity, salesPoint, channel, customerId = '', groups = [], lists = [], day }) => {
  const base = basePriceOf(product, salesPoint);
  const productId = product && product.i_d;
  const context = { channel, salesPoint, customerId, groups, day };
  // A till sells a VAT exclusive product with its VAT added (vatRules.js, withTillPrice), and a list's prices take the same.
  const factor = Number(product && product.vatFactor) || 1;
  for (const scope of SCOPE_ORDER) {
    let found = null;
    lists.forEach((list) => {
      if (list.scope !== scope || !listApplies(list, context)) return;
      const line = lineForQuantity(list.lines, productId, quantity);
      if (line && (!found || round2(line.price * factor) < found.price)) found = { price: round2(line.price * factor), floor: round2((line.floor || 0) * factor), listNo: list.listNo || '' };
    });
    if (found) return { base, ...found };
  }
  return { base, price: base, floor: 0, listNo: '' };
};

const minutesOf = (text) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/**
 * Whether a promotion runs at some moment in the stretch given. A moment is
 * { day: 'YYYY-MM-DD', weekday: 0-6 (Sunday 0), minutes: 0-1439 } in the
 * business's own time. The server passes when the order was started and when
 * it was paid, so a happy-hour price given while the order was open still
 * counts when it is paid a little after the hour ends.
 */
const promotionRuns = (promo, salesPoint, moments) => {
  if (promo.status && promo.status !== 'active') return false;
  if (Array.isArray(promo.salesPoints) && promo.salesPoints.length && !promo.salesPoints.some((name) => lowerOf(name) === lowerOf(salesPoint))) return false;
  return (moments || []).some((moment) => {
    if (!runsOn(promo, moment.day)) return false;
    if (Array.isArray(promo.days) && promo.days.length && !promo.days.includes(moment.weekday)) return false;
    const from = minutesOf(promo.fromTime);
    const to = minutesOf(promo.toTime);
    if (from === null || to === null) return true;
    // A window past midnight, such as 22:00 to 02:00, wraps round.
    return from <= to ? moment.minutes >= from && moment.minutes < to : moment.minutes >= from || moment.minutes < to;
  });
};

/**
 * Promotion discounts for a basket. items: [{ productId, category, quantity,
 * unitPrice, overridden }]. Each line takes the one promotion that saves it
 * the most; a line whose price was changed by hand takes none, since that
 * price is already the deal. Returns one { discount, promoNo } per item.
 */
const promotionsFor = (items, promos, { salesPoint, moments }) => {
  const running = (promos || []).filter((promo) => promotionRuns(promo, salesPoint, moments));
  const quantityOf = (productId) => items.reduce((sum, item) => sum + (item.productId === productId && !item.overridden ? Number(item.quantity || 0) : 0), 0);
  return items.map((item) => {
    let best = { discount: 0, promoNo: '' };
    if (item.overridden) return best;
    const quantity = Number(item.quantity || 0);
    const unit = round2(item.unitPrice);
    const factor = Number(item.vatFactor) || 1;
    running.forEach((promo) => {
      let discount = 0;
      if (promo.kind === 'timed_price' && promo.productId === item.productId && round2(promo.price * factor) < unit) {
        discount = (unit - round2(promo.price * factor)) * quantity;
      } else if (promo.kind === 'category_percent' && promo.category && lowerOf(promo.category) === lowerOf(item.category)) {
        discount = unit * quantity * Math.min(100, Math.max(0, Number(promo.percent || 0))) / 100;
      } else if (promo.kind === 'buy_get' && promo.getProductId === item.productId) {
        const buy = Math.max(1, Math.floor(Number(promo.buyQty || 1)));
        const get = Math.max(1, Math.floor(Number(promo.getQty || 1)));
        const percent = Math.min(100, Math.max(0, Number(promo.getPercent || 100)));
        // Buying the same product: every buy + get of it, the get part is off.
        // Buying another: each full buy of it lets get of this one go off.
        const free = promo.buyProductId === item.productId
          ? Math.floor(quantity / (buy + get)) * get
          : Math.min(quantity, Math.floor(quantityOf(promo.buyProductId) / buy) * get);
        discount = unit * free * percent / 100;
      }
      discount = round2(Math.min(discount, unit * quantity));
      if (discount > best.discount) best = { discount, promoNo: promo.promoNo || '' };
    });
    return best;
  });
};

/** A moment in the shape promotionRuns reads, from a Date in the device's own time. */
const localMoment = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return {
    day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    weekday: date.getDay(),
    minutes: date.getHours() * 60 + date.getMinutes(),
  };
};

const engine = { round2, basePriceOf, runsOn, lineForQuantity, listPriceFor, promotionRuns, promotionsFor, localMoment, minutesOf };
// ---- SHARED END ----

export default engine
