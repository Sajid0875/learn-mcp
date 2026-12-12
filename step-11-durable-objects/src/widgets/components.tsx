import { useRef, useState } from "react";
import {
  barPercent, maxMetric, money, parseCreatedOrder, parseOrdersData,
  parseSummaryData, resultText,
  type CreatedOrder, type FormData, type OrdersData, type SummaryData,
} from "./shared";

// The three fixed screens of step 9. The model picks one by picking its tool;
// each widget then works on its own: paging, regrouping and submitting call
// tools back through the host (app.callServerTool), and the server re-checks
// the caller's company on every one of those calls. No widget ever sends a
// company or user ID, and no widget makes a network request of its own.

export type ToolReply = {
  structuredContent?: unknown; isError?: boolean; content?: unknown;
};
export type CallTool = (name: string, args: Record<string, unknown>) => Promise<ToolReply>;
export type NotifyModel = (text: string) => void;

const errorText = (reply: ToolReply, fallback: string) =>
  resultText(reply) ?? fallback;

// ---- OrdersTable (list_orders) ---------------------------------------------
export function OrdersTable({ data, input, callTool }: {
  data: OrdersData; input: Record<string, unknown>; callTool: CallTool;
}) {
  const [page, setPage] = useState(data);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // A new tool result from the model replaces the page the widget paged to.
  const [seen, setSeen] = useState(data);
  if (seen !== data) { setSeen(data); setPage(data); setError(undefined); }

  async function nextPage() {
    if (!page.nextCursor || busy) return;
    setBusy(true); setError(undefined);
    try {
      // Same filters the model used, plus the cursor. The cursor is bound to
      // the signed-in user and company on the server, so it cannot be
      // replayed into another company's orders.
      const reply = await callTool("list_orders", { ...input, cursor: page.nextCursor });
      const next = reply.isError ? undefined : parseOrdersData(reply.structuredContent);
      if (next) setPage(next);
      else setError(errorText(reply, "Could not load the next page. Ask again in the chat."));
    } catch { setError("Could not load the next page. Ask again in the chat."); }
    finally { setBusy(false); }
  }

  return (
    <section aria-label="Orders">
      <h1>Orders</h1>
      <p className="sub">
        {page.pageCount} on this page · page revenue {money(page.pageRevenue)} USD
      </p>
      {page.orders.length === 0 ? <p>No orders match. Try a wider date range.</p> : (
        <div className="scroll">
          <table>
            <caption className="sr-only">Your company's orders, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Order</th><th scope="col">Date</th>
                <th scope="col">Customer</th><th scope="col" className="num">Lines</th>
                <th scope="col" className="num">Total (USD)</th>
              </tr>
            </thead>
            <tbody>
              {page.orders.map(order => (
                <tr key={order.orderId}>
                  <th scope="row">#{order.orderId}</th>
                  <td>{order.orderedOn}</td>
                  <td>{order.customerName}</td>
                  <td className="num">{order.lineCount}</td>
                  <td className="num">{money(order.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {page.nextCursor && (
        <button type="button" onClick={nextPage} disabled={busy}>
          {busy ? "Loading…" : "Next page"}
        </button>
      )}
    </section>
  );
}

// ---- SalesChart (get_sales_summary) -----------------------------------------
const GROUPS = [
  { value: "month", label: "By month" },
  { value: "product", label: "By product" },
  { value: "customer", label: "By customer" },
] as const;
type GroupBy = typeof GROUPS[number]["value"];

export function SalesChart({ data, input, callTool }: {
  data: SummaryData; input: Record<string, unknown>; callTool: CallTool;
}) {
  const [summary, setSummary] = useState(data);
  const [groupBy, setGroupBy] = useState<GroupBy>(
    GROUPS.some(g => g.value === input.groupBy) ? input.groupBy as GroupBy : "month",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [seen, setSeen] = useState(data);
  if (seen !== data) { setSeen(data); setSummary(data); setError(undefined); }

  async function regroup(next: GroupBy) {
    if (busy || next === groupBy) return;
    setBusy(true); setError(undefined);
    try {
      const reply = await callTool("get_sales_summary", { ...input, groupBy: next });
      const parsed = reply.isError ? undefined : parseSummaryData(reply.structuredContent);
      if (parsed) { setSummary(parsed); setGroupBy(next); }
      else setError(errorText(reply, "Could not reload the chart. Ask again in the chat."));
    } catch { setError("Could not reload the chart. Ask again in the chat."); }
    finally { setBusy(false); }
  }

  const max = maxMetric(summary.rows);
  return (
    <section aria-label="Sales summary">
      <h1>Sales summary</h1>
      <p className="sub">
        {summary.metric} · {summary.startDate} to {summary.endDate}
        {summary.truncated ? " · truncated: narrow the dates for the full picture" : ""}
      </p>
      <div className="row" role="group" aria-label="Group sales by">
        {GROUPS.map(group => (
          <button key={group.value} type="button" disabled={busy}
            aria-pressed={groupBy === group.value}
            className={groupBy === group.value ? "chip on" : "chip"}
            onClick={() => regroup(group.value)}>
            {group.label}
          </button>
        ))}
      </div>
      {summary.rows.length === 0 ? <p>No sales in this range.</p> : (
        <ul className="bars">
          {summary.rows.map(row => (
            <li key={row.label}>
              <span className="bar-label">{row.label}</span>
              <span className="bar-track" aria-hidden="true">
                <span className="bar" style={{ width: `${barPercent(row.metric, max)}%` }} />
              </span>
              <span className="bar-value">{row.metric}</span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}

// ---- OrderForm (show_order_form, submits via create_order) ------------------
type Line = { productId: string; quantity: string };

const cents = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
};

export function OrderForm({ data, callTool, notifyModel }: {
  data: FormData; callTool: CallTool; notifyModel: NotifyModel;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [customerId, setCustomerId] = useState("");
  const [orderedOn, setOrderedOn] = useState(today);
  const [lines, setLines] = useState<Line[]>([{ productId: "", quantity: "1" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<CreatedOrder>();
  // One requestId per order attempt: a retry after a lost response reuses it,
  // and create_order replays instead of recording the order twice.
  const requestId = useRef<string>(crypto.randomUUID());

  const priceOf = (productId: string) =>
    data.products.find(p => p.productId === Number(productId))?.catalogPrice;
  const estimateCents = lines.reduce((sum, line) => {
    const price = priceOf(line.productId);
    const quantity = Number(line.quantity);
    return price && Number.isInteger(quantity) && quantity > 0
      ? sum + cents(price) * quantity : sum;
  }, 0);
  const estimate = `${Math.floor(estimateCents / 100)}.${String(estimateCents % 100).padStart(2, "0")}`;

  function setLine(index: number, patch: Partial<Line>) {
    setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const items = lines
      .filter(line => line.productId !== "")
      .map(line => ({ productId: Number(line.productId), quantity: Number(line.quantity) }));
    if (!customerId) return setError("Choose a customer.");
    if (!orderedOn) return setError("Choose the order date.");
    if (items.length === 0) return setError("Add at least one product line.");
    if (new Set(items.map(i => i.productId)).size !== items.length)
      return setError("Use one line per product; increase its quantity instead.");
    if (items.some(i => !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 10000))
      return setError("Each quantity must be a whole number from 1 to 10,000.");
    setBusy(true); setError(undefined); setCreated(undefined);
    try {
      const reply = await callTool("create_order", {
        requestId: requestId.current,
        customerId: Number(customerId), orderedOn, items,
      });
      const order = reply.isError ? undefined : parseCreatedOrder(reply.structuredContent);
      if (!order) {
        setError(errorText(reply, "The order was not saved. Check the form and try again."));
        return;
      }
      setCreated(order);
      requestId.current = crypto.randomUUID(); // the next order is a new order
      notifyModel(
        `The user recorded order #${order.orderId} in the order form: `
        + `${order.lineCount} lines, ${order.total} USD.`,
      );
    } catch {
      setError("The order may not have been saved. Press Record order again; "
        + "the same request ID makes the retry safe.");
    } finally { setBusy(false); }
  }

  if (data.customers.length === 0 || data.products.length === 0) {
    return (
      <section aria-label="Record an order">
        <h1>Record an order</h1>
        <p>Your company has no {data.customers.length === 0 ? "customers" : "products"} yet,
          so there is nothing to order. Add catalog data first, then ask again.</p>
      </section>
    );
  }

  return (
    <section aria-label="Record an order">
      <h1>Record an order</h1>
      <p className="sub">For your signed-in company, at current catalog prices.
        Nothing is charged and no goods are sent.</p>
      <form onSubmit={submit}>
        <label>
          Customer
          <select value={customerId} required
            onChange={event => setCustomerId(event.target.value)}>
            <option value="">Choose a customer…</option>
            {data.customers.map(customer => (
              <option key={customer.customerId} value={customer.customerId}>
                {customer.name} ({customer.city})
              </option>
            ))}
          </select>
        </label>
        {(data.customersTruncated || data.productsTruncated) && (
          <p className="sub">Showing the first 50 customers and products.
            Ask in the chat if the one you need is missing.</p>
        )}
        <label>
          Order date
          <input type="date" value={orderedOn} required
            onChange={event => setOrderedOn(event.target.value)} />
        </label>
        <fieldset>
          <legend>Products</legend>
          {lines.map((line, index) => (
            <div className="row" key={index}>
              <label className="grow">
                Product {index + 1}
                <select value={line.productId}
                  onChange={event => setLine(index, { productId: event.target.value })}>
                  <option value="">Choose a product…</option>
                  {data.products.map(product => (
                    <option key={product.productId} value={product.productId}>
                      {product.name} — {money(product.catalogPrice)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quantity
                <input type="number" min={1} max={10000} step={1} value={line.quantity}
                  onChange={event => setLine(index, { quantity: event.target.value })} />
              </label>
              {lines.length > 1 && (
                <button type="button" className="quiet"
                  aria-label={`Remove product line ${index + 1}`}
                  onClick={() => setLines(current => current.filter((_, i) => i !== index))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          {lines.length < 20 && (
            <button type="button" className="quiet"
              onClick={() => setLines(current => [...current, { productId: "", quantity: "1" }])}>
              Add a product
            </button>
          )}
        </fieldset>
        <p className="sub" aria-live="polite">Estimated total: {money(estimate)} USD
          (the server confirms the saved total).</p>
        {error && <p role="alert" className="error">{error}</p>}
        {created && (
          <p role="status" className="ok">
            Order #{created.orderId} saved: {created.lineCount} lines,{" "}
            {money(created.total)} USD{created.replayed ? " (already saved; no duplicate)" : ""}.
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? "Recording…" : "Record order"}
        </button>
      </form>
    </section>
  );
}
