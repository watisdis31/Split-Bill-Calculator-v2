/**
 * Split-bill calculation engine.
 * Keep in sync with frontend/src/utils/calculations.ts
 *
 * All money values are integer minor units.
 * PERCENTAGE discounts are integer basis points (10% = 1000).
 *
 * Discount timing:
 * - BEFORE_CHARGES: discount is based on item subtotal
 * - AFTER_CHARGES: discount is based on subtotal + service + tax (tax omitted when taxIncluded)
 *
 * Tax and service are fixed amounts, not recalculated from a discounted subtotal.
 * When taxIncluded is true, printed tax is still reported but not added to the total.
 *
 * Additional fees (delivery bills) are added after everything above: they are not
 * discounted or taxed. They are split flat between peopleCount people, not by items.
 */

export function itemTotal(item) {
  return (Number(item.price) || 0) * (Number(item.quantity) || 0);
}

export function billSubtotal(items) {
  return (items || []).reduce((sum, item) => sum + itemTotal(item), 0);
}

export function getDiscountBase(subtotal, charges) {
  const items = Number(subtotal) || 0;
  if (charges.discountTiming === "AFTER_CHARGES") {
    const tax = charges.taxIncluded === true ? 0 : Number(charges.tax) || 0;
    return items + tax + (Number(charges.service) || 0);
  }
  return items;
}

export function getDiscountAmount(subtotal, charges) {
  const value = Number(charges.discount) || 0;
  const base = getDiscountBase(subtotal, charges);
  if (value <= 0 || base <= 0) return 0;

  if (charges.discountType === "PERCENTAGE") {
    const amount = Math.round((base * value) / 10000);
    return Math.min(Math.max(amount, 0), base);
  }

  return Math.min(value, base);
}

export function additionalFeesTotal(additionalFees) {
  return (additionalFees || []).reduce((sum, fee) => sum + (Number(fee.amount) || 0), 0);
}

/** Splits total into n integer shares that add up exactly; the remainder goes one unit at a time to the first shares. */
export function splitEvenly(total, n) {
  const count = Math.floor(Number(n) || 0);
  const amount = Math.max(Math.floor(Number(total) || 0), 0);
  if (count < 1) return [];
  const base = Math.floor(amount / count);
  const remainder = amount - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function calculateBillTotals(items, charges, additionalFees = []) {
  const subtotal = billSubtotal(items);
  const discountAmount = getDiscountAmount(subtotal, charges);
  const service = Number(charges.service) || 0;
  const tax = Number(charges.tax) || 0;
  const taxToAdd = charges.taxIncluded === true ? 0 : tax;

  let total;
  if (charges.discountTiming === "AFTER_CHARGES") {
    total = Math.max(subtotal + service + taxToAdd - discountAmount, 0);
  } else {
    total = Math.max(subtotal - discountAmount, 0) + service + taxToAdd;
  }
  const feesTotal = additionalFeesTotal(additionalFees);
  total += feesTotal;

  return {
    subtotal,
    discountAmount,
    service,
    tax,
    additionalFeesTotal: feesTotal,
    total,
  };
}

function roundShare(amount, personalSubtotal, divisor) {
  if (divisor <= 0 || personalSubtotal <= 0 || amount <= 0) return 0;
  return Math.round((amount * personalSubtotal) / divisor);
}

export function personalSubtotal(items, selections) {
  return (items || []).reduce((sum, item) => {
    const selected = Number(selections?.[item.id] ?? selections?.[item.ItemId] ?? 0) || 0;
    const qty = Math.min(Math.max(selected, 0), Number(item.quantity) || 0);
    return sum + (Number(item.price) || 0) * qty;
  }, 0);
}

export function calculatePersonalShare(
  items,
  charges,
  selections,
  additionalFees = [],
  peopleCount = null
) {
  const billTotalItems = billSubtotal(items);
  const yours = personalSubtotal(items, selections);
  const discountAmount = getDiscountAmount(billTotalItems, charges);
  const service = Number(charges.service) || 0;
  const tax = Number(charges.tax) || 0;
  const people = Math.floor(Number(peopleCount) || 0);
  const feesTotal = additionalFeesTotal(additionalFees);
  const personalAdditionalFees = people >= 1 ? Math.round(feesTotal / people) : 0;

  if (billTotalItems <= 0 || yours <= 0) {
    return {
      billSubtotal: billTotalItems,
      personalSubtotal: yours,
      personalDiscount: 0,
      personalService: 0,
      personalTax: 0,
      personalAdditionalFees,
      finalAmount: personalAdditionalFees,
      discountAmount,
    };
  }

  const personalDiscount = roundShare(discountAmount, yours, billTotalItems);
  const personalService = roundShare(service, yours, billTotalItems);
  const personalTax = roundShare(tax, yours, billTotalItems);
  const taxToAdd = charges.taxIncluded === true ? 0 : personalTax;
  const finalAmount =
    yours - personalDiscount + personalService + taxToAdd + personalAdditionalFees;

  return {
    billSubtotal: billTotalItems,
    personalSubtotal: yours,
    personalDiscount,
    personalService,
    personalTax,
    personalAdditionalFees,
    finalAmount,
    discountAmount,
  };
}

export function unitPriceFromMultiple(totalPrice, quantity) {
  const qty = Number(quantity) || 0;
  const total = Number(totalPrice) || 0;
  if (qty < 1 || total <= 0) return 0;
  return Math.round(total / qty);
}
