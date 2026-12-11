import { describe, expect, it } from "vitest";
import { call, mcp } from "./helpers";
import {
  barPercent, maxMetric, parseCreatedOrder, parseFormData,
  parseOrdersData, parseSummaryData,
} from "../src/widgets/shared";
import { widgetBundleBytes } from "../src/widgets/generated";

// Step 9 contract tests, runnable offline: the tool-to-widget linkage the
// host relies on, the ui:// resources, and the widget-side shape checks.
// Rendering inside Claude/ChatGPT can only be checked in those clients
// (see NOTES.md); what can be pinned down here is everything they consume.

type Tool = {
  name: string; description?: string;
  _meta?: { ui?: { resourceUri?: string; visibility?: string[] } };
};
type Resource = {
  uri: string; name: string; mimeType?: string;
  _meta?: { ui?: { csp?: Record<string, string[]>; prefersBorder?: boolean } };
};

const EXPECTED = {
  list_orders: "ui://stockroom/orders-table.html",
  get_sales_summary: "ui://stockroom/sales-chart.html",
  show_order_form: "ui://stockroom/order-form.html",
} as const;

describe("widgets: tool to UI linkage", () => {
  it("links exactly the three screen tools to their ui:// resources", async () => {
    const tools = (await mcp("tools/list")).result?.tools as Tool[];
    for (const [name, uri] of Object.entries(EXPECTED)) {
      const tool = tools.find(t => t.name === name);
      expect(tool?._meta?.ui?.resourceUri, name).toBe(uri);
      // Descriptions are how the model picks a screen; each must say so.
      expect(tool?.description, name).toMatch(/table|chart|form/i);
    }
    // create_order is what the form calls back; it opens no screen itself.
    const create = tools.find(t => t.name === "create_order");
    expect(create?._meta?.ui?.resourceUri).toBeUndefined();
    const linked = tools.filter(t => t._meta?.ui?.resourceUri).map(t => t.name).sort();
    expect(linked).toEqual(Object.keys(EXPECTED).sort());
  });

  it("lists the three widget resources with a no-outside-origin CSP", async () => {
    const resources = (await mcp("resources/list")).result?.resources as Resource[];
    expect(resources.map(r => r.uri).sort()).toEqual(Object.values(EXPECTED).sort());
    for (const resource of resources) {
      expect(resource.mimeType, resource.uri).toBe("text/html;profile=mcp-app");
      expect(resource._meta?.ui?.csp, resource.uri).toEqual({
        connectDomains: [], resourceDomains: [], frameDomains: [],
      });
    }
  });

  it("serves self-contained HTML per widget, with no external references", async () => {
    expect(widgetBundleBytes).toBeLessThanOrEqual(700_000);
    for (const uri of Object.values(EXPECTED)) {
      const reply = await mcp("resources/read", { uri });
      const contents = reply.result?.contents as {
        uri: string; mimeType: string; text: string;
        _meta?: { ui?: { csp?: Record<string, string[]> } };
      }[];
      expect(contents).toHaveLength(1);
      const [page] = contents as [typeof contents[number]];
      expect(page.uri).toBe(uri);
      expect(page.mimeType).toBe("text/html;profile=mcp-app");
      expect(page._meta?.ui?.csp?.connectDomains).toEqual([]);
      expect(page.text).toContain('<div id="root">');
      expect(page.text).toContain("__STOCKROOM_WIDGET__");
      // No client-specific APIs, no external scripts/styles/images, and the
      // page holds no company data (that arrives per tool call).
      expect(page.text).not.toContain("window.openai");
      expect(page.text).not.toMatch(/<script[^>]+src=/);
      expect(page.text).not.toMatch(/<link[^>]+href=/);
      expect(page.text).not.toMatch(/<img[^>]+src=["']https?:/);
      expect(page.text.length).toBeLessThanOrEqual(720_000);
    }
    // Each shell selects its own screen from the shared bundle.
    const orders = await mcp("resources/read", { uri: EXPECTED.list_orders });
    expect(orders.result?.contents[0].text).toContain('__STOCKROOM_WIDGET__="orders"');
    const form = await mcp("resources/read", { uri: EXPECTED.show_order_form });
    expect(form.result?.contents[0].text).toContain('__STOCKROOM_WIDGET__="order-form"');
    expect(form.result?.contents[0].text).toContain("Record order");
  });

  it("refuses a guessed resource URI", async () => {
    const reply = await mcp("resources/read", { uri: "ui://stockroom/other-company.html" });
    expect(reply.error ?? reply.result?.isError).toBeTruthy();
  });
});

describe("widgets: result shape checks (untrusted host boundary)", () => {
  it("accepts the server's shapes and rejects anything else", () => {
    const orders = {
      orders: [{
        orderId: 1, orderedOn: "2025-01-02", customerId: 2,
        customerName: "<img src=x onerror=alert(1)>", lineCount: 2, total: "10.50",
      }],
      pageCount: 1, pageRevenue: "10.50", currency: "USD", nextCursor: "abc",
    };
    // A hostile customer name survives as data; React renders it as text.
    expect(parseOrdersData(orders)?.orders[0]?.customerName).toContain("<img");
    expect(parseOrdersData({ ...orders, currency: "EUR" })).toBeUndefined();
    expect(parseOrdersData({ ...orders, orders: [{ orderId: "1" }] })).toBeUndefined();
    expect(parseOrdersData(undefined)).toBeUndefined();

    const summary = {
      question: "monthly_revenue", startDate: "2025-01-01", endDate: "2026-01-01",
      rows: [{ label: "2025-01", metric: "120.00" }, { label: "2025-02", metric: "60.00" }],
      truncated: false, metric: "revenue_usd",
    };
    expect(parseSummaryData(summary)?.rows).toHaveLength(2);
    expect(parseSummaryData({ ...summary, rows: [{ label: 1, metric: "2" }] })).toBeUndefined();
    expect(maxMetric(summary.rows)).toBe(120);
    expect(barPercent("60.00", 120)).toBe(50);
    expect(barPercent("-5", 120)).toBe(0);
    expect(barPercent("not-a-number", 120)).toBe(0);

    const form = {
      customers: [{ customerId: 1, name: "A", city: "Lahore" }],
      products: [{ productId: 1, name: "Rice case", category: "Food", catalogPrice: "42.00", currency: "USD" }],
      customersTruncated: false, productsTruncated: true, currency: "USD",
    };
    expect(parseFormData(form)?.productsTruncated).toBe(true);
    expect(parseFormData({ ...form, products: [{ productId: 1 }] })).toBeUndefined();

    expect(parseCreatedOrder({
      orderId: 37, requestId: "r", lineCount: 1, total: "42.00",
      currency: "USD", replayed: false,
    })?.orderId).toBe(37);
    expect(parseCreatedOrder({ orderId: 37 })).toBeUndefined();
  });

  it("keeps the text fallback: widget tools still answer without a widget", async () => {
    // No database here, so the data tools fail recoverably; the point is the
    // reply is a readable text error, never a blank or widget-only result.
    const reply = await call("show_order_form", {});
    expect(reply.content[0]?.type).toBe("text");
    expect(reply.content[0]?.text.length).toBeGreaterThan(0);
  });
});
