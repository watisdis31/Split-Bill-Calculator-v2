import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Layout, Button } from "../components/Layout";
import { ItemForm } from "../components/ItemForm";
import { ItemList } from "../components/ItemList";
import type { DraftItem } from "../components/ItemList";
import { ChargesForm, ChoiceRow } from "../components/ChargesForm";
import { AdditionalFeesForm, validateDeliveryFields } from "../components/AdditionalFeesForm";
import { MAX_SCAN_IMAGES, ScanImagePicker } from "../components/ScanImagePicker";
import { BillSummary } from "../components/BillSummary";
import { ShareBillPanel } from "../components/ShareBillPanel";
import { AccountPrompt, AlertMessage, FieldError, useToast } from "../components/Feedback";
import { Loading } from "../components/Loading";
import { api } from "../services/api";
import { getErrorMessage, useAuth } from "../hooks/useAuth";
import { billSubtotal } from "../utils/calculations";
import { parseMoneyInput } from "../utils/currency";
import { fileToScanDataUrl } from "../utils/image";
import type { AdditionalFee, BillCharges, BillType, Currency, ScannedBill } from "../types";
import Swal, { type SweetAlertOptions } from "sweetalert2";

const emptyCharges: BillCharges = {
  discount: 0,
  discountType: "PERCENTAGE",
  discountTiming: "BEFORE_CHARGES",
  service: 0,
  tax: 0,
  taxIncluded: false,
};

const GUEST_DRAFT_KEY = "easysplitbill:guest-draft";
const SAVE_SHARE_MESSAGE = "Create an account or login to save or share your bill.";
const SCAN_LOGIN_MESSAGE = "Create an account or login to scan a bill.";
const SCAN_COOLDOWN_MS = 10000;
// Stay under the ~4.5 MB request body limit once base64 inflates the images by a third.
const MAX_SCAN_TOTAL_BYTES = 3 * 1024 * 1024;

async function filesToScanImages(files: File[]): Promise<string[]> {
  let quality = files.length > 1 ? 0.8 : 0.95;
  for (;;) {
    const images = await Promise.all(files.map((file) => fileToScanDataUrl(file, quality)));
    const bytes = images.reduce((sum, image) => sum + image.length * 0.75, 0);
    if (files.length === 1 || bytes <= MAX_SCAN_TOTAL_BYTES) return images;
    if (quality <= 0.5) {
      throw new Error("These images are too large together. Remove some and try again.");
    }
    quality -= 0.2;
  }
}

const scanAlertDefaults: SweetAlertOptions = {
  position: "top",
  buttonsStyling: false,
  customClass: {
    container: "scan-swal-container",
    popup: "scan-swal-popup",
    title: "scan-swal-title",
    htmlContainer: "scan-swal-text",
    icon: "scan-swal-icon",
    loader: "scan-swal-loader",
    confirmButton: "scan-swal-confirm",
    cancelButton: "scan-swal-cancel",
    timerProgressBar: "scan-swal-progress",
  },
};

interface GuestDraft {
  title: string;
  restaurantName: string;
  currencyId: number | null;
  items: Array<{
    key: string;
    name: string;
    price: number;
    quantity: number;
    notes: string | null;
  }>;
  charges: BillCharges;
  billType?: BillType;
  additionalFees?: AdditionalFee[];
  peopleCount?: number | null;
}

function newKey() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isCharges(value: unknown): value is BillCharges {
  if (!value || typeof value !== "object") return false;
  const charges = value as BillCharges;
  return (
    typeof charges.discount === "number" &&
    typeof charges.service === "number" &&
    typeof charges.tax === "number" &&
    (charges.discountType === "PERCENTAGE" || charges.discountType === "FIXED") &&
    (charges.discountTiming === "BEFORE_CHARGES" || charges.discountTiming === "AFTER_CHARGES")
  );
}

function readGuestDraft(): GuestDraft | null {
  try {
    const raw = sessionStorage.getItem(GUEST_DRAFT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as GuestDraft;
    if (!data || typeof data !== "object") return null;
    if (typeof data.title !== "string" || typeof data.restaurantName !== "string") return null;
    if (data.currencyId !== null && typeof data.currencyId !== "number") return null;
    if (!Array.isArray(data.items) || !isCharges(data.charges)) return null;
    return {
      billType: data.billType === "delivery" ? "delivery" : "normal",
      peopleCount: typeof data.peopleCount === "number" ? data.peopleCount : null,
      additionalFees: Array.isArray(data.additionalFees)
        ? data.additionalFees.filter(
            (fee) =>
              fee &&
              typeof fee.id === "string" &&
              typeof fee.name === "string" &&
              typeof fee.amount === "number"
          )
        : [],
      title: data.title,
      restaurantName: data.restaurantName,
      currencyId: data.currencyId,
      charges: {
        ...data.charges,
        taxIncluded: data.charges.taxIncluded === true,
      },
      items: data.items
        .filter(
          (item) =>
            item &&
            typeof item.name === "string" &&
            typeof item.price === "number" &&
            typeof item.quantity === "number"
        )
        .map((item) => ({
          key: typeof item.key === "string" ? item.key : newKey(),
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          notes: typeof item.notes === "string" ? item.notes : null,
        })),
    };
  } catch {
    return null;
  }
}

function writeGuestDraft(draft: GuestDraft) {
  try {
    sessionStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore quota / private-mode failures */
  }
}

function clearGuestDraft() {
  try {
    sessionStorage.removeItem(GUEST_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

function showScanAlert(options: SweetAlertOptions) {
  return Swal.fire({ ...scanAlertDefaults, ...options } as SweetAlertOptions);
}

export function BillEditorPage() {
  const { billId } = useParams();
  const isNew = !billId;
  const navigate = useNavigate();
  const { user } = useAuth();
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [title, setTitle] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [currencyId, setCurrencyId] = useState<number | null>(null);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [charges, setCharges] = useState<BillCharges>(emptyCharges);
  const [billType, setBillType] = useState<BillType>("normal");
  const [additionalFees, setAdditionalFees] = useState<AdditionalFee[]>([]);
  const [peopleCount, setPeopleCount] = useState<number | null>(null);
  const [scanFiles, setScanFiles] = useState<File[]>([]);
  const [scanWarning, setScanWarning] = useState("");
  const [deliverySubmitAttempted, setDeliverySubmitAttempted] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(billId ? Number(billId) : null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [currencyError, setCurrencyError] = useState("");
  const [titleError, setTitleError] = useState("");
  const [restaurantError, setRestaurantError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanCooldown, setScanCooldown] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const restaurantInputRef = useRef<HTMLInputElement | null>(null);
  const cooldownTimer = useRef<number | null>(null);
  const draftReady = useRef(false);
  const { notify } = useToast();

  const currency = useMemo(
    () => currencies.find((c) => c.id === currencyId) || currencies[0],
    [currencies, currencyId]
  );

  const itemsSubtotal = useMemo(() => billSubtotal(items), [items]);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const currencyRes = await api.currencies();
        if (cancelled) return;
        setCurrencies(currencyRes.data.currencies);
        setCurrencyError("");
        const idr = currencyRes.data.currencies.find((c) => c.code === "IDR");
        setCurrencyId(idr?.id ?? currencyRes.data.currencies[0]?.id ?? null);

        if (billId) {
          const billRes = await api.getBill(Number(billId));
          if (cancelled) return;
          const bill = billRes.data.bill;
          if (!bill.isOwner) {
            setError("You are not authorized to edit this bill.");
            setLoadFailed(true);
            return;
          }
          setTitle(bill.title);
          setRestaurantName(bill.restaurantName || "");
          setCurrencyId(bill.currency.id);
          setCharges({
            ...bill.charges,
            taxIncluded: bill.charges.taxIncluded === true,
          });
          setBillType(bill.billType === "delivery" ? "delivery" : "normal");
          setAdditionalFees(bill.additionalFees ?? []);
          setPeopleCount(bill.peopleCount ?? null);
          setShareToken(bill.shareToken || null);
          setSavedId(bill.id);
          setItems(
            bill.items.map((item) => ({
              key: String(item.id),
              id: item.id,
              name: item.name,
              price: item.price,
              quantity: item.quantity,
              notes: item.notes,
            }))
          );
        } else {
          const draft = readGuestDraft();
          if (draft) {
            setTitle(draft.title);
            setRestaurantName(draft.restaurantName);
            setCharges(draft.charges);
            setItems(draft.items);
            setBillType(draft.billType ?? "normal");
            setAdditionalFees(draft.additionalFees ?? []);
            setPeopleCount(draft.peopleCount ?? null);
            if (
              draft.currencyId &&
              currencyRes.data.currencies.some((c) => c.id === draft.currencyId)
            ) {
              setCurrencyId(draft.currencyId);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          if (billId) {
            setError(getErrorMessage(err, "Could not load bill."));
            setLoadFailed(true);
          } else {
            setCurrencyError(getErrorMessage(err, "Failed to load currencies."));
          }
        }
      } finally {
        if (!cancelled) {
          draftReady.current = true;
          setLoading(false);
        }
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [billId]);

  useEffect(() => {
    return () => {
      if (cooldownTimer.current) window.clearTimeout(cooldownTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!isNew || user || loading || !draftReady.current) return;
    writeGuestDraft({
      title,
      restaurantName,
      currencyId,
      items: items.map((item) => ({
        key: item.key,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        notes: item.notes,
      })),
      charges,
      billType,
      additionalFees,
      peopleCount,
    });
  }, [title, restaurantName, currencyId, items, charges, billType, additionalFees, peopleCount, isNew, user, loading]);

  function persistGuestDraft() {
    writeGuestDraft({
      title,
      restaurantName,
      currencyId,
      items: items.map((item) => ({
        key: item.key,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        notes: item.notes,
      })),
      charges,
      billType,
      additionalFees,
      peopleCount,
    });
  }

  function requireAccount() {
    persistGuestDraft();
    notify("info", SAVE_SHARE_MESSAGE);
  }

  function startCooldown() {
    setScanCooldown(true);
    if (cooldownTimer.current) window.clearTimeout(cooldownTimer.current);
    cooldownTimer.current = window.setTimeout(() => {
      setScanCooldown(false);
      cooldownTimer.current = null;
    }, SCAN_COOLDOWN_MS);
  }

  function applyScan(scan: ScannedBill) {
    const code = scan.currencyCode?.trim().toUpperCase();
    const match = code ? currencies.find((entry) => entry.code === code) : undefined;
    const nextCurrency = match || currency;
    if (!nextCurrency) return false;
    if (match) setCurrencyId(match.id);

    if (scan.restaurantName) {
      setRestaurantName(scan.restaurantName);
      setRestaurantError("");
    }

    const nextItems: DraftItem[] = [];
    for (const item of scan.items) {
      const price = parseMoneyInput(String(item.unitPrice), nextCurrency.decimalPlaces);
      if (price === null) continue;
      nextItems.push({
        key: newKey(),
        name: item.name,
        price,
        quantity: item.quantity,
        notes: typeof item.notes === "string" && item.notes.trim() ? item.notes.trim() : null,
      });
    }
    if (nextItems.length === 0) {
      setScanError("No items could be read from this bill. Please try a clearer photo.");
      return false;
    }
    setItems(nextItems);

    const tax =
      parseMoneyInput(String(scan.tax ?? 0), nextCurrency.decimalPlaces, { allowZero: true }) ?? 0;
    const service =
      parseMoneyInput(String(scan.service ?? 0), nextCurrency.decimalPlaces, { allowZero: true }) ?? 0;
    const discount =
      parseMoneyInput(String(scan.discount ?? 0), nextCurrency.decimalPlaces, { allowZero: true }) ?? 0;
    setCharges({
      ...emptyCharges,
      tax,
      service,
      discount,
      discountType: discount > 0 ? "FIXED" : "PERCENTAGE",
      taxIncluded: scan.taxIncluded === true,
    });

    const warnings = [...(scan.warnings ?? [])];
    const scannedFees = scan.additionalCharges ?? [];
    // Delivery bills switch the type automatically; the toggle stays available as a manual override.
    const detectedDelivery = scan.detectedBillType === "delivery" || scannedFees.length > 0;
    if (billType === "delivery" || detectedDelivery) {
      if (billType !== "delivery") {
        setBillType("delivery");
        warnings.push(
          `Detected a delivery bill${scan.platform ? ` (${scan.platform})` : ""} and switched to Delivery. ` +
            (peopleCount ? "" : "Enter how many people share the fees.")
        );
      }
      setAdditionalFees(
        scannedFees.flatMap((charge) => {
          const amount = parseMoneyInput(String(charge.amount), nextCurrency.decimalPlaces);
          return amount === null ? [] : [{ id: newKey(), name: charge.name, amount }];
        })
      );
    }
    setScanWarning(warnings.join(" "));
    setScanError("");
    return true;
  }

  function startScan() {
    if (!user) {
      persistGuestDraft();
      notify("info", SCAN_LOGIN_MESSAGE);
      return;
    }
    if (scanning || scanCooldown) return;
    fileInputRef.current?.click();
  }

  function addScanFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const combined = [...scanFiles, ...picked];
    if (combined.length > MAX_SCAN_IMAGES) {
      notify("info", `You can scan up to ${MAX_SCAN_IMAGES} images at once.`);
    }
    setScanFiles(combined.slice(0, MAX_SCAN_IMAGES));
    setScanError("");
  }

  async function runScan() {
    const files = scanFiles;
    if (files.length === 0 || scanning) return;
    setScanning(true);
    setScanError("");
    void showScanAlert({
      title: "Scanning bill...",
      text: "Please wait while we read the receipt.",
      allowOutsideClick: false,
      allowEscapeKey: false,
      showConfirmButton: false,
      didOpen: () => Swal.showLoading(),
    });
    try {
      const images = await filesToScanImages(files);
      const res = await api.scanBill(images, (retryNumber, totalRetries) => {
        Swal.update({
          ...scanAlertDefaults,
          title: "Retrying scan...",
          text: `The scan service is temporarily unavailable. Retry ${retryNumber} of ${totalRetries}...`,
          showConfirmButton: false,
        });
        Swal.showLoading();
      });
      let scanSucceeded = false;
      if (items.length > 0) {
        const replaceResult = await showScanAlert({
          icon: "warning",
          title: "Replace current items?",
          text: "Scanning this bill will replace the items and charges you already entered.",
          showCancelButton: true,
          confirmButtonText: "Replace",
          cancelButtonText: "Cancel",
          focusCancel: true,
          reverseButtons: true,
        });
        if (!replaceResult.isConfirmed) return;
        scanSucceeded = applyScan(res.data.scan);
      } else {
        scanSucceeded = applyScan(res.data.scan);
      }
      if (!scanSucceeded) {
        await showScanAlert({
          icon: "error",
          title: "Scan failed",
          text: "No items could be read from this bill. Please try a clearer photo.",
        });
        return;
      }
      setScanFiles([]);
      await showScanAlert({
        icon: "success",
        title: "Scan complete",
        text:
          items.length > 0
            ? "Review the scanned items and confirm the replacement."
            : "Review the scanned items before saving.",
      });
    } catch (err) {
      const message = getErrorMessage(err, "Could not scan this bill.");
      setScanError(message);
      await showScanAlert({
        icon: "error",
        title: "Scan failed",
        text: message,
      });
    } finally {
      setScanning(false);
      startCooldown();
    }
  }

  function addItem(item: Omit<DraftItem, "key" | "id">) {
    setItems((current) => [...current, { ...item, key: newKey() }]);
    setError("");
  }

  function saveEditedItem(item: DraftItem, values: Omit<DraftItem, "key" | "id">) {
    setItems((current) =>
      current.map((row) => (row.key === item.key ? { ...row, ...values } : row))
    );
  }

  async function save() {
    if (!currency) return;
    const trimmed = title.trim();
    const trimmedRestaurant = restaurantName.trim();
    let nextTitleError = "";
    let nextRestaurantError = "";
    if (!trimmed) {
      nextTitleError = "Bill title is required.";
    }
    if (trimmedRestaurant.length > 255) {
      nextRestaurantError = "Restaurant name must be at most 255 characters.";
    }
    setTitleError(nextTitleError);
    setRestaurantError(nextRestaurantError);
    if (nextTitleError || nextRestaurantError) {
      const firstInvalidInput = nextTitleError
        ? titleInputRef.current
        : restaurantInputRef.current;
      firstInvalidInput?.scrollIntoView({ behavior: "smooth", block: "center" });
      firstInvalidInput?.focus({ preventScroll: true });
      return;
    }
    if (billType === "delivery") {
      const deliveryError = validateDeliveryFields(additionalFees, peopleCount);
      if (deliveryError) {
        setError(deliveryError);
        setDeliverySubmitAttempted(true);
        window.requestAnimationFrame(() => {
          const invalid = document.querySelector<HTMLElement>(
            '.fee-row [aria-invalid="true"], #people-count[aria-invalid="true"]'
          );
          invalid?.scrollIntoView({ behavior: "smooth", block: "center" });
          invalid?.focus({ preventScroll: true });
        });
        return;
      }
    }
    if (!user) {
      requireAccount();
      return;
    }
    setSaving(true);
    setError("");
    const payload = {
      title: trimmed,
      restaurantName: trimmedRestaurant || null,
      currencyId: currency.id,
      tax: charges.tax,
      service: charges.service,
      discount: charges.discount,
      discountType: charges.discountType,
      discountTiming: charges.discountTiming,
      taxIncluded: charges.taxIncluded === true,
      billType,
      peopleCount: billType === "delivery" ? peopleCount : null,
      additionalFees: billType === "delivery" ? additionalFees : [],
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        notes: item.notes,
      })),
    };
    try {
      if (savedId) {
        const res = await api.updateBill(savedId, payload);
        setSavedId(res.data.bill.id);
        setShareToken(res.data.bill.shareToken || shareToken);
        setRestaurantName(res.data.bill.restaurantName || "");
        setItems(
          res.data.bill.items.map((item) => ({
            key: String(item.id),
            id: item.id,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            notes: item.notes,
          }))
        );
        notify("success", "Bill saved successfully.");
        clearGuestDraft();
      } else {
        const res = await api.createBill(payload);
        setSavedId(res.data.bill.id);
        setShareToken(res.data.bill.shareToken || null);
        notify("success", "Bill created successfully.");
        clearGuestDraft();
        navigate(`/bills/${res.data.bill.id}`, { replace: true });
      }
    } catch (err) {
      setError(getErrorMessage(err, "Could not save bill."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <Layout>
        <h1 className="page-title">{isNew && !savedId ? "New bill" : "Edit bill"}</h1>
        <Loading message={isNew && !savedId ? "Loading currencies..." : "Loading bill..."} />
      </Layout>
    );
  }

  if (loadFailed) {
    return (
      <Layout>
        <h1 className="page-title">Edit bill</h1>
        <AlertMessage type="error" message={error} />
      </Layout>
    );
  }

  if (currencyError) {
    return (
      <Layout>
        <h1 className="page-title">New bill</h1>
        <AlertMessage type="error" message={currencyError} />
      </Layout>
    );
  }

  if (!currency) {
    return (
      <Layout>
        <h1 className="page-title">{isNew && !savedId ? "New bill" : "Edit bill"}</h1>
        <AlertMessage type="error" message="No currencies are available." />
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="bill-section-header">
        <h1 className="page-title bill-section-title">{isNew && !savedId ? "New bill" : "Edit bill"}</h1>
        <Button
          loading={scanning}
          loadingLabel="Scanning bill..."
          disabled={scanCooldown}
          className={scanCooldown && !scanning ? "btn-scan-cooldown" : ""}
          style={
            scanCooldown && !scanning
              ? ({ "--scan-cooldown-ms": `${SCAN_COOLDOWN_MS}ms` } as React.CSSProperties)
              : undefined
          }
          onClick={startScan}
        >
          {scanCooldown && !scanning ? "Scan bill (wait...)" : "Scan bill"}
        </Button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={addScanFiles}
      />
      <AlertMessage type="error" message={scanError} />
      <AlertMessage type="warning" message={scanWarning} onDismiss={() => setScanWarning("")} />
      <ScanImagePicker
        files={scanFiles}
        scanning={scanning}
        onAddMore={() => fileInputRef.current?.click()}
        onRemove={(index) => setScanFiles((current) => current.filter((_, i) => i !== index))}
        onScan={() => void runScan()}
        onCancel={() => setScanFiles([])}
      />

      <section className="card">
        <h2>Bill information</h2>
        <div className="stack">
          <div className="field">
            <label htmlFor="title">Bill title</label>
            <input
              ref={titleInputRef}
              id="title"
              className={`input${titleError ? " input-invalid" : ""}`}
              value={title}
              aria-invalid={Boolean(titleError)}
              aria-describedby={titleError ? "title-error" : undefined}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleError("");
              }}
              placeholder="Dinner With Friends"
            />
            <FieldError id="title-error" message={titleError} />
          </div>
          <div className="fields-split fields-split-wide">
            <div className="field">
              <label htmlFor="restaurant-name">Restaurant name (optional)</label>
              <input
                ref={restaurantInputRef}
                id="restaurant-name"
                className={`input${restaurantError ? " input-invalid" : ""}`}
                value={restaurantName}
                aria-invalid={Boolean(restaurantError)}
                aria-describedby={restaurantError ? "restaurant-name-error" : undefined}
                onChange={(e) => {
                  setRestaurantName(e.target.value);
                  setRestaurantError("");
                }}
                placeholder="Enter restaurant name"
              />
              <FieldError id="restaurant-name-error" message={restaurantError} />
            </div>
            <div className="field">
              <label htmlFor="currency">Currency</label>
              <select
                id="currency"
                className="select"
                value={currency.id}
                onChange={(e) => setCurrencyId(Number(e.target.value))}
              >
                {currencies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ChoiceRow<BillType>
            label="Bill type"
            name="bill-type"
            value={billType}
            options={[
              { value: "normal", text: "Normal bill" },
              { value: "delivery", text: "Delivery bill" },
            ]}
            onChange={setBillType}
          />
        </div>
      </section>

      <section className="card">
        <h2>Add item</h2>
        <ItemForm currency={currency} onSubmit={addItem} />
      </section>

      <section className="card">
        <h2>All orders</h2>
        <ItemList
          items={items}
          currency={currency}
          editable
          onSave={saveEditedItem}
          onDelete={(item) => setItems((current) => current.filter((row) => row.key !== item.key))}
        />
      </section>

      <section className="card">
        <h2>Discount / Service / Tax</h2>
        <ChargesForm
          key={currency.id}
          currency={currency}
          charges={charges}
          subtotal={itemsSubtotal}
          onChange={setCharges}
        />
      </section>

      {billType === "delivery" ? (
        <section className="card">
          <h2>Additional fees</h2>
          <AdditionalFeesForm
            key={currency.id}
            currency={currency}
            fees={additionalFees}
            peopleCount={peopleCount}
            showErrors={deliverySubmitAttempted}
            onFeesChange={setAdditionalFees}
            onPeopleCountChange={setPeopleCount}
          />
        </section>
      ) : null}

      <section className="card">
        <h2>Bill summary</h2>
        <BillSummary
          items={items}
          charges={charges}
          currency={currency}
          additionalFees={billType === "delivery" ? additionalFees : []}
          peopleCount={billType === "delivery" ? peopleCount : null}
        />
      </section>

      <AlertMessage type="error" message={error} />

      {!user && isNew ? (
        <AccountPrompt
          note="You can create and calculate this bill as a guest."
          message={SAVE_SHARE_MESSAGE}
          redirect="/bills/new"
          onNavigate={persistGuestDraft}
        />
      ) : null}

      <Button
        className="btn-block"
        loading={saving}
        loadingLabel={savedId ? "Saving..." : "Creating bill..."}
        onClick={() => void save()}
      >
        {savedId ? "Save bill" : "Create bill"}
      </Button>

      {!user && isNew ? (
        <Button className="btn-secondary btn-block" onClick={requireAccount} style={{ marginTop: "1rem" }}>
          Share bill
        </Button>
      ) : null}

      {savedId ? (
        <>
          <Link className="btn btn-secondary btn-block" to={`/bills/${savedId}`} style={{ margin: "1rem 0" }}>
            Open bill
          </Link>
          <section className="card">
            <h2>Share bill</h2>
            <ShareBillPanel billId={savedId} shareToken={shareToken} />
          </section>
        </>
      ) : null}

    </Layout>
  );
}
