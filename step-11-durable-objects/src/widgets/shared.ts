// Pure helpers shared by the three widgets. No React and no host APIs here,
// so the unit tests can import this file directly. The widgets treat every
// tool result as untrusted input (it crossed a host boundary): they check
// the shape before rendering, and React renders every string as text, never
// as HTML, so a customer name cannot inject markup into the chat.

export type OrderRow = {
  orderId: number; orderedOn: string; customerId: number;
  customerName: string; lineCount: number; total: string;
};
export type OrdersData = {
  orders: OrderRow[]; nextCursor?: string; pageCount: number;
  pageRevenue: string; currency: "USD";
};
export type SummaryData = {
  question: string; startDate: string; endDate: string;
  rows: { label: string; metric: string }[]; truncated: boolean; metric: string;
};
export type FormData = {
  customers: { customerId: number; name: string; city: string }[];
  products: { productId: number; name: string; category: string; catalogPrice: string; currency: "USD" }[];
  customersTruncated: boolean; productsTruncated: boolean; currency: "USD";
};
export type CreatedOrder = {
  orderId: number; requestId: string; lineCount: number;
  total: string; currency: "USD"; replayed: boolean;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1;
const isText = (v: unknown): v is string => typeof v === "string";
const isMoney = (v: unknown): v is string =>
  typeof v === "string" && /^-?\d+\.\d{2}$/.test(v);

export function parseOrdersData(value: unknown): OrdersData | undefined {
  if (!isRecord(value) || !Array.isArray(value.orders) || value.currency !== "USD") return undefined;
  const orders: OrderRow[] = [];
  for (const row of value.orders) {
    if (!isRecord(row) || !isId(row.orderId) || !isText(row.orderedOn) || !isId(row.customerId)
      || !isText(row.customerName) || !isId(row.lineCount) || !isMoney(row.total)) return undefined;
    orders.push({
      orderId: row.orderId, orderedOn: row.orderedOn, customerId: row.customerId,
      customerName: row.customerName, lineCount: row.lineCount, total: row.total,
    });
  }
  if (!isId(value.pageCount) && value.pageCount !== 0) return undefined;
  if (!isMoney(value.pageRevenue)) return undefined;
  if (value.nextCursor !== undefined && !isText(value.nextCursor)) return undefined;
  return {
    orders, pageCount: value.pageCount as number, pageRevenue: value.pageRevenue,
    currency: "USD", ...(value.nextCursor ? { nextCursor: value.nextCursor } : {}),
  };
}

export function parseSummaryData(value: unknown): SummaryData | undefined {
  if (!isRecord(value) || !Array.isArray(value.rows)) return undefined;
  if (!isText(value.question) || !isText(value.startDate) || !isText(value.endDate)
    || !isText(value.metric) || typeof value.truncated !== "boolean") return undefined;
  const rows: SummaryData["rows"] = [];
  for (const row of value.rows) {
    if (!isRecord(row) || !isText(row.label) || !isText(row.metric)) return undefined;
    rows.push({ label: row.label, metric: row.metric });
  }
  return {
    question: value.question, startDate: value.startDate, endDate: value.endDate,
    rows, truncated: value.truncated, metric: value.metric,
  };
}

export function parseFormData(value: unknown): FormData | undefined {
  if (!isRecord(value) || !Array.isArray(value.customers) || !Array.isArray(value.products)
    || value.currency !== "USD") return undefined;
  const customers: FormData["customers"] = [];
  for (const row of value.customers) {
    if (!isRecord(row) || !isId(row.customerId) || !isText(row.name) || !isText(row.city)) return undefined;
    customers.push({ customerId: row.customerId, name: row.name, city: row.city });
  }
  const products: FormData["products"] = [];
  for (const row of value.products) {
    if (!isRecord(row) || !isId(row.productId) || !isText(row.name) || !isText(row.category)
      || !isMoney(row.catalogPrice) || row.currency !== "USD") return undefined;
    products.push({
      productId: row.productId, name: row.name, category: row.category,
      catalogPrice: row.catalogPrice, currency: "USD",
    });
  }
  return {
    customers, products, currency: "USD",
    customersTruncated: value.customersTruncated === true,
    productsTruncated: value.productsTruncated === true,
  };
}

export function parseCreatedOrder(value: unknown): CreatedOrder | undefined {
  if (!isRecord(value) || !isId(value.orderId) || !isText(value.requestId)
    || !isId(value.lineCount) || !isMoney(value.total) || value.currency !== "USD"
    || typeof value.replayed !== "boolean") return undefined;
  return {
    orderId: value.orderId, requestId: value.requestId, lineCount: value.lineCount,
    total: value.total, currency: "USD", replayed: value.replayed,
  };
}

// Money stays exact decimal text end to end; only the bar lengths use floats.
export const money = (value: string) => `$${value}`;

// Bar width as a percentage of the largest row. Non-numeric or negative
// metrics (counts can be either) get a zero-width bar but still show as text.
export function barPercent(metric: string, max: number): number {
  const value = Number(metric);
  if (!Number.isFinite(value) || value <= 0 || max <= 0) return 0;
  return Math.min(100, Math.round((value / max) * 1000) / 10);
}
export const maxMetric = (rows: { metric: string }[]) =>
  rows.reduce((max, row) => Math.max(max, Number(row.metric) || 0), 0);

// The text block of a tool result, for error messages a person can act on.
export function resultText(result: { content?: unknown }): string | undefined {
  if (!Array.isArray(result.content)) return undefined;
  const first = result.content.find(
    (part): part is { type: string; text: string } =>
      isRecord(part) && part.type === "text" && typeof part.text === "string",
  );
  return first?.text;
}
