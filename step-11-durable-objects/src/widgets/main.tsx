import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp, useHostStyles, type McpUiHostContext } from "@modelcontextprotocol/ext-apps/react";
import { OrderForm, OrdersTable, SalesChart, type CallTool } from "./components";
import {
  parseFormData, parseOrdersData, parseSummaryData, resultText,
  type FormData, type OrdersData, type SummaryData,
} from "./shared";
import { WIDGET_CSS } from "./styles";

// One bundle serves all three ui:// resources; the server sets
// __STOCKROOM_WIDGET__ in each HTML shell to pick the screen. The host
// renders this page in a sandboxed iframe: it can reach no network origin,
// so every read and write goes back through the host as a tool call, with
// the signed-in user's token, and the server re-checks their company.
type Kind = "orders" | "sales" | "order-form";
const kind = (globalThis as { __STOCKROOM_WIDGET__?: string }).__STOCKROOM_WIDGET__ as Kind;

type State =
  | { status: "waiting" }
  | { status: "error"; message: string }
  | { status: "orders"; data: OrdersData; input: Record<string, unknown> }
  | { status: "sales"; data: SummaryData; input: Record<string, unknown> }
  | { status: "order-form"; data: FormData };

const style = document.createElement("style");
style.textContent = WIDGET_CSS;
document.head.appendChild(style);

function Widget() {
  const [state, setState] = useState<State>({ status: "waiting" });
  const [input, setInput] = useState<Record<string, unknown>>({});
  const [hostContext, setHostContext] = useState<McpUiHostContext>();

  const { app, isConnected, error } = useApp({
    appInfo: { name: `stockroom-${kind}`, version: "11.0.0" },
    capabilities: {},
    onAppCreated: created => {
      // Handlers first, before connect(): the host may deliver the tool
      // input and result as soon as the handshake finishes.
      created.ontoolinput = params => {
        if (params.arguments && typeof params.arguments === "object") {
          setInput(params.arguments as Record<string, unknown>);
        }
      };
      created.ontoolresult = result => {
        if (result.isError) {
          setState({
            status: "error",
            message: resultText(result) ?? "That tool call failed. Ask again in the chat.",
          });
          return;
        }
        // structuredContent is the typed result; the text block stays the
        // answer for clients that render no widgets.
        if (kind === "orders") {
          const data = parseOrdersData(result.structuredContent);
          setState(data
            ? { status: "orders", data, input: {} }
            : { status: "error", message: "The orders result was not in the expected shape." });
        } else if (kind === "sales") {
          const data = parseSummaryData(result.structuredContent);
          setState(data
            ? { status: "sales", data, input: {} }
            : { status: "error", message: "The sales result was not in the expected shape." });
        } else {
          const data = parseFormData(result.structuredContent);
          setState(data
            ? { status: "order-form", data }
            : { status: "error", message: "The order form data was not in the expected shape." });
        }
      };
      created.onhostcontextchanged = context =>
        setHostContext(previous => ({ ...previous, ...context }));
    },
  });
  // Host theme and style variables (light/dark, fonts) follow the chat.
  useHostStyles(app, app?.getHostContext());

  const callTool: CallTool = async (name, args) => {
    if (!app) throw new Error("not connected");
    return app.callServerTool({ name, arguments: args });
  };
  const notifyModel = (text: string) => {
    // Silent context update: the model learns the order was recorded without
    // a fake user message appearing in the chat.
    void app?.updateModelContext({ content: [{ type: "text", text }] }).catch(() => {});
  };

  const insets = hostContext?.safeAreaInsets;
  const padding = insets
    ? `${12 + insets.top}px ${12 + insets.right}px ${12 + insets.bottom}px ${12 + insets.left}px`
    : undefined;

  return (
    <main style={padding ? { padding } : undefined}>
      {error ? (
        <p role="alert" className="error">
          This screen could not connect to the chat host. The text answer above still applies.
        </p>
      ) : !isConnected || state.status === "waiting" ? (
        <p aria-live="polite">Loading…</p>
      ) : state.status === "error" ? (
        <p role="alert" className="error">{state.message}</p>
      ) : state.status === "orders" ? (
        <OrdersTable data={state.data} input={input} callTool={callTool} />
      ) : state.status === "sales" ? (
        <SalesChart data={state.data} input={input} callTool={callTool} />
      ) : (
        <OrderForm data={state.data} callTool={callTool} notifyModel={notifyModel} />
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><Widget /></StrictMode>);
