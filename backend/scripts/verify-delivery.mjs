// Run from backend/: node scripts/verify-delivery.mjs
// Checks delivery-bill additions against the real modules (not copies).
import assert from "node:assert/strict";
import {
  calculateBillTotals,
  calculatePersonalShare,
  splitEvenly,
} from "../lib/calculations.js";
import { parseBillListQuery, parseBillPayload, parseScanImages } from "../lib/validate.js";
import { normalizeScan } from "../lib/gemini.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const charges = {
  discount: 0,
  discountType: "PERCENTAGE",
  discountTiming: "BEFORE_CHARGES",
  service: 0,
  tax: 0,
  taxIncluded: false,
};
const items = [
  { id: 1, price: 60000, quantity: 1 },
  { id: 2, price: 40000, quantity: 1 },
];
const fees = [
  { id: "a", name: "Delivery Fee", amount: 10000 },
  { id: "b", name: "Service Fee", amount: 5000 },
  { id: "c", name: "Platform Fee", amount: 3000 },
];

check("normal bill totals unchanged (no fees)", () => {
  const totals = calculateBillTotals(items, { ...charges, service: 5000, tax: 11000 });
  assert.equal(totals.total, 116000);
  assert.equal(totals.additionalFeesTotal, 0);
});

check("delivery example: 100,000 + 10,000 + 5,000 + 3,000 = 118,000", () => {
  assert.equal(calculateBillTotals(items, charges, fees).total, 118000);
});

check("fees are not discounted or taxed", () => {
  const totals = calculateBillTotals(items, { ...charges, discount: 1000, discountType: "PERCENTAGE" }, fees);
  assert.equal(totals.discountAmount, 10000);
  assert.equal(totals.total, 100000 - 10000 + 18000);
});

check("splitEvenly sums exactly for 1-7 people", () => {
  for (const total of [118000, 18000, 1, 0, 100001]) {
    for (let n = 1; n <= 7; n += 1) {
      const shares = splitEvenly(total, n);
      assert.equal(shares.length, n);
      assert.equal(shares.reduce((a, b) => a + b, 0), total);
      assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
    }
  }
  assert.deepEqual(splitEvenly(118000, 3), [39334, 39333, 39333]);
  assert.deepEqual(splitEvenly(100, 0), []);
});

check("personal share: flat fee split regardless of items", () => {
  const a = calculatePersonalShare(items, charges, { 1: 1 }, fees, 2);
  const b = calculatePersonalShare(items, charges, { 2: 1 }, fees, 2);
  assert.equal(a.personalAdditionalFees, 9000);
  assert.equal(b.personalAdditionalFees, 9000);
  assert.equal(a.finalAmount, 60000 + 9000);
  assert.equal(b.finalAmount, 40000 + 9000);
  assert.equal(a.finalAmount + b.finalAmount, 118000);
});

check("personal share: normal bill identical without fees", () => {
  const share = calculatePersonalShare(items, { ...charges, service: 10000 }, { 1: 1 });
  assert.equal(share.personalAdditionalFees, 0);
  assert.equal(share.finalAmount, 60000 + 6000);
});

const base = { title: "t", currencyId: 1 };

check("validate: normal bill ignores people count and fees", () => {
  const { value } = parseBillPayload({ ...base, billType: "normal", peopleCount: 3, additionalFees: [{ id: "x", name: "n", amount: 1 }] });
  assert.equal(value.billType, "normal");
  assert.equal(value.peopleCount, null);
  assert.deepEqual(value.additionalFees, []);
});

check("validate: bill type defaults to normal on create", () => {
  const { value } = parseBillPayload(base);
  assert.equal(value.billType, "normal");
  assert.equal(value.peopleCount, null);
});

check("validate: delivery requires a people count", () => {
  assert.ok(parseBillPayload({ ...base, billType: "delivery", additionalFees: [] }).error);
  assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: 0 }).error);
  const ok = parseBillPayload({ ...base, billType: "delivery", peopleCount: 2, additionalFees: fees });
  assert.equal(ok.value.peopleCount, 2);
  assert.equal(ok.value.additionalFees.length, 3);
});

check("validate: bad fees are rejected", () => {
  const bad = (additionalFees) =>
    assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: 2, additionalFees }).error);
  bad([{ id: "a", name: "", amount: 100 }]);
  bad([{ id: "a", name: "Fee", amount: 0 }]);
  bad([{ id: "a", name: "Fee", amount: 1.5 }]);
  bad([{ id: "a", name: "Fee", amount: 1 }, { id: "a", name: "Other", amount: 1 }]);
  bad("nope");
});

check("validate: PATCH of fees without bill type is rejected; bill type alone is fine", () => {
  assert.ok(parseBillPayload({ peopleCount: 2 }, { partial: true }).error);
  const { value } = parseBillPayload({ billType: "normal" }, { partial: true });
  assert.equal(value.peopleCount, null);
  assert.deepEqual(value.additionalFees, []);
  assert.deepEqual(parseBillPayload({ title: "x" }, { partial: true }).value, { title: "x" });
});

const png = (size) => `data:image/png;base64,${Buffer.alloc(size, 1).toString("base64")}`;

check("scan images: legacy single image and arrays", () => {
  assert.equal(parseScanImages({ image: png(10) }).value.length, 1);
  assert.equal(parseScanImages({ images: [png(10), png(10)] }).value.length, 2);
  assert.ok(parseScanImages({}).error);
  assert.ok(parseScanImages({ images: [] }).error);
  assert.ok(parseScanImages({ images: Array(6).fill(png(10)) }).error);
  assert.ok(parseScanImages({ images: [png(2 * 1024 * 1024), png(2 * 1024 * 1024)] }).error);
  assert.ok(parseScanImages({ images: ["not an image"] }).error);
});

check("normalizeScan: additional charges, duplicate fee, identical items kept", () => {
  const scan = normalizeScan({
    items: [
      { name: "Nasi Goreng", quantity: 1, unitPrice: 30000 },
      { name: "Nasi Goreng", quantity: 1, unitPrice: 30000 },
    ],
    additionalCharges: [
      { name: "Delivery Fee", amount: 10000 },
      { name: "delivery fee", amount: 10000 },
      { name: "Platform Fee", amount: 3000 },
      { name: "Bad", amount: -5 },
    ],
    grandTotal: 73000,
    detectedBillType: "delivery",
    platform: "GrabFood",
  });
  assert.equal(scan.items.length, 2);
  assert.equal(scan.additionalCharges.length, 2);
  assert.equal(scan.totalsMatch, true);
  assert.deepEqual(scan.warnings, []);
  assert.equal(scan.detectedBillType, "delivery");
  assert.equal(scan.platform, "GrabFood");
});

check("normalizeScan: totals mismatch adds a warning; single-image shape intact", () => {
  const mismatch = normalizeScan({
    items: [{ name: "A", quantity: 1, unitPrice: 10000 }],
    grandTotal: 99999,
  });
  assert.equal(mismatch.totalsMatch, false);
  assert.equal(mismatch.warnings.length, 1);
  const plain = normalizeScan({ items: [{ name: "A", quantity: 2, unitPrice: 5000 }] });
  assert.deepEqual(plain.additionalCharges, []);
  assert.equal(plain.detectedBillType, null);
  assert.equal(plain.totalsMatch, null);
});

check("line total in unitPrice is divided by quantity (7 risol = 32,900)", () => {
  const scan = normalizeScan({
    items: [{ name: "Risol", quantity: 7, unitPrice: 32900, lineTotal: 32900 }],
  });
  assert.equal(scan.items[0].unitPrice, 4700);
  assert.equal(scan.warnings.length, 1);
});

check("line total repaired from the printed subtotal when lineTotal is missing", () => {
  const scan = normalizeScan({
    items: [
      { name: "Risol", quantity: 7, unitPrice: 32900 },
      { name: "Es Teh", quantity: 1, unitPrice: 8000 },
    ],
    subtotal: 40900,
    grandTotal: 40900,
  });
  assert.equal(scan.items[0].unitPrice, 4700);
  assert.equal(scan.items[1].unitPrice, 8000);
  assert.equal(scan.totalsMatch, true);
});

check("correctly priced multi-quantity items are left alone", () => {
  const scan = normalizeScan({
    items: [{ name: "Kopi", quantity: 3, unitPrice: 20000, lineTotal: 60000 }],
    subtotal: 60000,
  });
  assert.equal(scan.items[0].unitPrice, 20000);
  assert.deepEqual(scan.warnings, []);
});

check("ambiguous or unmatched totals change nothing", () => {
  const scan = normalizeScan({
    items: [
      { name: "A", quantity: 2, unitPrice: 10000 },
      { name: "B", quantity: 2, unitPrice: 10000 },
    ],
    subtotal: 99999,
  });
  assert.equal(scan.items[0].unitPrice, 10000);
  assert.equal(scan.items[1].unitPrice, 10000);
});

check("delivery bill without a people count is rejected on create and update", () => {
  for (const options of [{}, { partial: true }]) {
    const missing = parseBillPayload({ ...base, billType: "delivery", additionalFees: fees }, options);
    assert.match(missing.error, /Number of people is required/);
    assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: "", additionalFees: [] }, options).error);
    assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: null, additionalFees: [] }, options).error);
    assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: 51, additionalFees: [] }, options).error);
    assert.ok(parseBillPayload({ ...base, billType: "delivery", peopleCount: 2.5, additionalFees: [] }, options).error);
  }
  assert.ok(parseBillPayload({ ...base, billType: "pickup" }).error);
});

check("fee amount upper bound and control characters", () => {
  const withFee = (fee) =>
    parseBillPayload({ ...base, billType: "delivery", peopleCount: 2, additionalFees: [fee] });
  assert.ok(withFee({ id: "a", name: "Fee", amount: 1e15 }).error);
  assert.equal(withFee({ id: "a", name: "Fee", amount: 999999999999 }).error, undefined);
  assert.ok(withFee({ id: "a", name: "Fee\u0000", amount: 5 }).error);
  assert.ok(withFee({ id: "a\u0000b", name: "Fee", amount: 5 }).error);
});

check("oversized scan images report status 413; malformed ones stay 400", () => {
  const huge = parseScanImages({ image: png(5 * 1024 * 1024) });
  assert.equal(huge.status, 413);
  const total = parseScanImages({ images: [png(2 * 1024 * 1024), png(2 * 1024 * 1024)] });
  assert.equal(total.status, 413);
  assert.equal(parseScanImages({ image: "nope" }).status, undefined);
});

check("list query bill type filter", () => {
  const q = (value) => parseBillListQuery(new URLSearchParams(value ? { billType: value } : {})).billType;
  assert.equal(q("delivery"), "delivery");
  assert.equal(q("normal"), "normal");
  assert.equal(q("bogus"), "");
  assert.equal(q(""), "");
});

console.log(`\n${passed} checks passed`);
