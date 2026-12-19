import type { AdditionalFee, BillCharges, Currency } from "../types";
import {
  calculateBillTotals,
  calculatePercentage,
  formatSummaryChargePercentage,
  getDiscountPercentageForDisplay,
  splitEvenly,
} from "../utils/calculations";
import { formatMoney } from "../utils/currency";

export function BillSummary({
  items,
  charges,
  currency,
  additionalFees = [],
  peopleCount = null,
}: {
  items: Array<{ price: number; quantity: number }>;
  charges: BillCharges;
  currency: Currency;
  additionalFees?: AdditionalFee[];
  peopleCount?: number | null;
}) {
  const totals = calculateBillTotals(items, charges, additionalFees);
  const feeShares =
    additionalFees.length > 0 && peopleCount ? splitEvenly(totals.additionalFeesTotal, peopleCount) : [];
  const serviceLabel = formatSummaryChargePercentage(
    calculatePercentage(totals.service, totals.subtotal)
  );
  const taxLabel = formatSummaryChargePercentage(calculatePercentage(totals.tax, totals.subtotal));
  const discountLabel = formatSummaryChargePercentage(
    getDiscountPercentageForDisplay(charges, totals.subtotal, totals.discountAmount)
  );

  return (
    <div>
      <div className="total-line">
        <span>Items</span>
        <span>{formatMoney(totals.subtotal, currency)}</span>
      </div>
      <div className="total-line">
        <span>{discountLabel ? `Discount (${discountLabel})` : "Discount"}</span>
        <span>-{formatMoney(totals.discountAmount, currency)}</span>
      </div>
      <div className="total-line">
        <span>{serviceLabel ? `Service (${serviceLabel})` : "Service"}</span>
        <span>{formatMoney(totals.service, currency)}</span>
      </div>
      <div className="total-line">
        <span>
          {charges.taxIncluded
            ? taxLabel
              ? `Tax (included, ${taxLabel})`
              : "Tax (included)"
            : taxLabel
              ? `Tax (${taxLabel})`
              : "Tax"}
        </span>
        <span>{formatMoney(totals.tax, currency)}</span>
      </div>
      {additionalFees.map((fee) => (
        <div className="total-line" key={fee.id}>
          <span>{fee.name || "Additional fee"}</span>
          <span>{formatMoney(fee.amount, currency)}</span>
        </div>
      ))}
      {feeShares.length > 0 ? (
        <p className="muted">
          Additional fees are split equally between {feeShares.length}{" "}
          {feeShares.length === 1 ? "person" : "people"}: {formatMoney(feeShares[0], currency)} each
          {feeShares[0] !== feeShares[feeShares.length - 1]
            ? ` (${formatMoney(feeShares[feeShares.length - 1], currency)} for the last ${
                feeShares.filter((share) => share === feeShares[feeShares.length - 1]).length
              })`
            : ""}
          .
        </p>
      ) : null}
      <div className="you-pay">
        <div className="you-pay-label">Bill total</div>
        <div className="you-pay-amount">{formatMoney(totals.total, currency)}</div>
      </div>
    </div>
  );
}
