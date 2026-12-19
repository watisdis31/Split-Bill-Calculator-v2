import { useState } from "react";
import type { AdditionalFee, Currency } from "../types";
import { additionalFeesTotal } from "../utils/calculations";
import { formatMoney, minorToEditableInput, parseMoneyInput } from "../utils/currency";
import { Button } from "./Layout";
import { FieldError } from "./Feedback";

const MAX_FEES = 20;

function newFeeId() {
  return `fee_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function peopleCountError(peopleCount: number | null): string {
  if (peopleCount === null || !Number.isFinite(peopleCount)) {
    return "Number of people is required.";
  }
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 50) {
    return "Enter a whole number from 1 to 50.";
  }
  return "";
}

/** Returns an error message for the fees/people count, or "" when valid. Used by the editor before saving. */
export function validateDeliveryFields(fees: AdditionalFee[], peopleCount: number | null): string {
  if (fees.some((fee) => !fee.name.trim())) return "Every additional fee needs a name.";
  if (fees.some((fee) => !(fee.amount > 0))) return "Every additional fee needs an amount greater than 0.";
  return peopleCountError(peopleCount);
}

export function AdditionalFeesForm({
  currency,
  fees,
  peopleCount,
  showErrors,
  onFeesChange,
  onPeopleCountChange,
}: {
  currency: Currency;
  fees: AdditionalFee[];
  peopleCount: number | null;
  /** true after the user tried to save, so empty required fields show their errors */
  showErrors: boolean;
  onFeesChange: (fees: AdditionalFee[]) => void;
  onPeopleCountChange: (count: number | null) => void;
}) {
  // Amount inputs are edited as text; the parsed minor-unit value lives in `fees`.
  const [amountText, setAmountText] = useState<Record<string, string>>({});
  const [peopleTouched, setPeopleTouched] = useState(false);
  const peopleError = peopleCountError(peopleCount);
  const showPeopleError = Boolean(peopleError) && (showErrors || peopleTouched);

  function textFor(fee: AdditionalFee) {
    return amountText[fee.id] ?? (fee.amount > 0 ? minorToEditableInput(fee.amount, currency.decimalPlaces) : "");
  }

  function updateFee(id: string, patch: Partial<AdditionalFee>) {
    onFeesChange(fees.map((fee) => (fee.id === id ? { ...fee, ...patch } : fee)));
  }

  function changeAmount(fee: AdditionalFee, raw: string) {
    setAmountText((current) => ({ ...current, [fee.id]: raw }));
    updateFee(fee.id, { amount: parseMoneyInput(raw, currency.decimalPlaces) ?? 0 });
  }

  function removeFee(id: string) {
    onFeesChange(fees.filter((fee) => fee.id !== id));
  }

  return (
    <div className="stack">
      {fees.length === 0 ? <p className="muted">No additional fees yet.</p> : null}
      {fees.map((fee, index) => {
        const text = textFor(fee);
        const amountInvalid = (text.trim() !== "" || showErrors) && fee.amount <= 0;
        const nameInvalid = showErrors && !fee.name.trim();
        return (
          <div className="fee-row" key={fee.id}>
            <div className="field">
              <label htmlFor={`fee-name-${fee.id}`}>Fee name</label>
              <input
                id={`fee-name-${fee.id}`}
                className={`input${nameInvalid ? " input-invalid" : ""}`}
                aria-invalid={nameInvalid}
                value={fee.name}
                maxLength={100}
                placeholder={index === 0 ? "Delivery Fee" : "Service Fee"}
                onChange={(e) => updateFee(fee.id, { name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`fee-amount-${fee.id}`}>Amount</label>
              <input
                id={`fee-amount-${fee.id}`}
                className={`input${amountInvalid ? " input-invalid" : ""}`}
                inputMode="decimal"
                value={text}
                aria-invalid={amountInvalid}
                title={amountInvalid ? "Enter a valid amount." : undefined}
                placeholder={currency.decimalPlaces === 0 ? "0" : `0.${"0".repeat(currency.decimalPlaces)}`}
                onChange={(e) => changeAmount(fee, e.target.value)}
              />
            </div>
            <Button
              type="button"
              className="btn-secondary fee-remove"
              aria-label={`Remove ${fee.name || "fee"}`}
              onClick={() => removeFee(fee.id)}
            >
              Remove
            </Button>
          </div>
        );
      })}

      <Button
        type="button"
        className="btn-secondary"
        disabled={fees.length >= MAX_FEES}
        onClick={() => onFeesChange([...fees, { id: newFeeId(), name: "", amount: 0 }])}
      >
        Add fee
      </Button>

      <div className="total-line">
        <span>Total additional fees</span>
        <span>{formatMoney(additionalFeesTotal(fees), currency)}</span>
      </div>

      <div className="field">
        <label htmlFor="people-count">Number of people sharing the fees (required)</label>
        <input
          id="people-count"
          className={`input${showPeopleError ? " input-invalid" : ""}`}
          aria-invalid={showPeopleError}
          aria-describedby={showPeopleError ? "people-count-error" : undefined}
          required
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          step={1}
          value={peopleCount ?? ""}
          placeholder="e.g. 3"
          onBlur={() => setPeopleTouched(true)}
          onChange={(e) => {
            const value = e.target.value;
            onPeopleCountChange(value === "" ? null : Math.floor(Number(value)));
          }}
        />
        <FieldError id="people-count-error" message={showPeopleError ? peopleError : ""} />
        <p className="muted">Delivery fees are split equally between this many people.</p>
      </div>
    </div>
  );
}
