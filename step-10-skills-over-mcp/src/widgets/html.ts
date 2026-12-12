import { widgetBundle } from "./generated";

// The three ui:// resources. Each is a self-contained HTML page (React, the
// ext-apps client and the widget code inlined by `npm run build:widgets`):
// the sandbox allows no external scripts, styles or network calls, so
// nothing here may reference an outside origin. The pages themselves hold
// no company data; data arrives per tool call, scoped to the caller.
export const WIDGETS = [
  {
    kind: "orders",
    uri: "ui://stockroom/orders-table.html",
    name: "Orders table",
    description: "Interactive table of the signed-in company's orders, with paging.",
  },
  {
    kind: "sales",
    uri: "ui://stockroom/sales-chart.html",
    name: "Sales chart",
    description: "Bar chart of the signed-in company's sales summary, regroupable by month, product or customer.",
  },
  {
    kind: "order-form",
    uri: "ui://stockroom/order-form.html",
    name: "Order form",
    description: "Form to record a sales order for the signed-in company; submits through create_order.",
  },
] as const;

export type WidgetKind = typeof WIDGETS[number]["kind"];

export function widgetHtml(kind: WidgetKind): string {
  const title = WIDGETS.find(w => w.kind === kind)?.name ?? "Stockroom";
  // Escape the one sequence that could end the script element early; inside
  // JavaScript string literals <\/script> means exactly </script>.
  const bundle = widgetBundle.replaceAll("</script", "<\\/script");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
</head>
<body>
<div id="root"><main><p>Loading…</p></main></div>
<script>globalThis.__STOCKROOM_WIDGET__=${JSON.stringify(kind)};</script>
<script>${bundle}</script>
</body>
</html>`;
}
