import { ApiError } from "../types";
import type {
  AdditionalFee,
  ApiSuccess,
  Bill,
  BillCharges,
  BillItem,
  BillListItem,
  BillType,
  Currency,
  ScannedBill,
  SharedBillAccess,
  User,
} from "../types";

const configured = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const BASE = import.meta.env.DEV ? configured || "http://localhost:3000" : "";
const SESSION_EXPIRED_EVENT = "easysplitbill:session-expired";

function notifySessionExpired(path: string, status: number) {
  if (status !== 401) return;
  if (path.startsWith("/api/auth/login") || path.startsWith("/api/auth/register") || path.startsWith("/api/auth/me")) {
    return;
  }
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

export { SESSION_EXPIRED_EVENT };

const SCAN_RETRY_COUNT = 2;
const SCAN_RETRY_BASE_DELAY_MS = 500;

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}

async function retryScanOn503<T>(
  operation: () => Promise<T>,
  onRetry?: (retryNumber: number, totalRetries: number) => void
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 503 || attempt >= SCAN_RETRY_COUNT) {
        throw error;
      }
      onRetry?.(attempt + 1, SCAN_RETRY_COUNT);
      await wait(SCAN_RETRY_BASE_DELAY_MS * 2 ** attempt);
    }
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<ApiSuccess<T>> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new ApiError("Network error. Please check your connection.", 0);
  }

  let json: { success?: boolean; message?: string; data?: T } = {};
  try {
    json = await response.json();
  } catch {
    throw new ApiError("Unexpected backend error", response.status || 500);
  }

  if (!response.ok || json.success === false) {
    notifySessionExpired(path, response.status);
    throw new ApiError(json.message || "Request failed", response.status || 500);
  }

  return json as ApiSuccess<T>;
}

export const api = {
  register(username: string, password: string) {
    return request<{ user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },
  login(username: string, password: string) {
    return request<{ user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },
  logout() {
    return request<Record<string, never>>("/api/auth/logout", { method: "POST" });
  },
  me() {
    return request<{ user: User | null }>("/api/auth/me");
  },
  currencies() {
    return request<{ currencies: Currency[] }>("/api/currencies");
  },
  listBills({
    page = 1,
    limit = 5,
    scope = "owned",
    search = "",
    restaurant = "",
    month,
    year,
    sort = "desc",
    billType = "",
  }: {
    page?: number;
    limit?: number;
    scope?: "owned" | "saved";
    search?: string;
    restaurant?: string;
    month?: number | "";
    year?: number | "";
    sort?: "asc" | "desc";
    billType?: BillType | "";
  } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      scope,
      sort: sort === "asc" ? "asc" : "desc",
    });
    const trimmed = search.trim();
    if (trimmed) params.set("search", trimmed);
    const trimmedRestaurant = restaurant.trim();
    if (trimmedRestaurant) params.set("restaurant", trimmedRestaurant);
    if (month) params.set("month", String(month));
    if (year) params.set("year", String(year));
    if (billType) params.set("billType", billType);
    return request<{
      bills: BillListItem[];
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasPreviousPage: boolean;
      hasNextPage: boolean;
      years: number[];
      restaurants: string[];
    }>(`/api/bills?${params.toString()}`);
  },
  getBill(billId: number) {
    return request<{ bill: Bill }>(`/api/bills/${billId}`);
  },
  createBill(payload: {
    title: string;
    restaurantName?: string | null;
    currencyId: number;
    tax: number;
    service: number;
    discount: number;
    discountType: BillCharges["discountType"];
    discountTiming: BillCharges["discountTiming"];
    taxIncluded?: boolean;
    billType?: BillType;
    peopleCount?: number | null;
    additionalFees?: AdditionalFee[];
    items: Array<{ name: string; price: number; quantity: number; notes: string | null }>;
  }) {
    return request<{ bill: Bill }>("/api/bills", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateBill(
    billId: number,
    payload: {
      title?: string;
      restaurantName?: string | null;
      currencyId?: number;
      tax?: number;
      service?: number;
      discount?: number;
      discountType?: BillCharges["discountType"];
      discountTiming?: BillCharges["discountTiming"];
      taxIncluded?: boolean;
      billType?: BillType;
      peopleCount?: number | null;
      additionalFees?: AdditionalFee[];
      items?: Array<{
        id?: number;
        name: string;
        price: number;
        quantity: number;
        notes: string | null;
      }>;
    }
  ) {
    return request<{ bill: Bill }>(`/api/bills/${billId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  deleteBill(billId: number) {
    return request<Record<string, never>>(`/api/bills/${billId}`, { method: "DELETE" });
  },
  addItem(billId: number, item: Omit<BillItem, "id" | "createdAt" | "updatedAt">) {
    return request<{ item: BillItem }>(`/api/bills/${billId}/items`, {
      method: "POST",
      body: JSON.stringify(item),
    });
  },
  updateItem(itemId: number, item: Partial<Omit<BillItem, "id">>) {
    return request<{ item: BillItem }>(`/api/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(item),
    });
  },
  deleteItem(itemId: number) {
    return request<Record<string, never>>(`/api/items/${itemId}`, { method: "DELETE" });
  },
  shareBill(billId: number) {
    return request<{ shareToken: string; shareUrl: string; bill: Bill }>(
      `/api/bills/${billId}/share`,
      { method: "POST" }
    );
  },
  getSharedBill(shareToken: string) {
    return request<{ bill: Bill; access: SharedBillAccess }>(
      `/api/shared-bills/${encodeURIComponent(shareToken)}`
    );
  },
  saveSharedBill(shareToken: string) {
    return request<{ access: SharedBillAccess }>(
      `/api/shared-bills/${encodeURIComponent(shareToken)}/save`,
      { method: "POST" }
    );
  },
  unsaveSharedBill(shareToken: string) {
    return request<{ access: SharedBillAccess }>(
      `/api/shared-bills/${encodeURIComponent(shareToken)}/save`,
      { method: "DELETE" }
    );
  },
  unsaveBill(billId: number) {
    return request<{ access: SharedBillAccess }>(`/api/bills/${billId}/save`, {
      method: "DELETE",
    });
  },
  scanBill(images: string[], onRetry?: (retryNumber: number, totalRetries: number) => void) {
    return retryScanOn503(() =>
      request<{ scan: ScannedBill }>("/api/bills/scan", {
        method: "POST",
        body: JSON.stringify({ images }),
      }),
      onRetry
    );
  },
};
