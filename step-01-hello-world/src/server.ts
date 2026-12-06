import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Builds a brand-new MCP server for ONE request. createMcpHandler calls this
// factory on every request, so nothing from one caller can leak into another
// caller's response, and any copy of the Worker can answer any request.
export function createServer(): McpServer {
  const server = new McpServer({ name: "stockroom-hello", version: "1.0.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Greet a person by name with a short, friendly welcome message from Stockroom. " +
        "Use this when the user asks you to say hello to or welcome someone.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1, "A non-empty name is required.")
          .max(100, "Names are limited to 100 characters.")
          // No control characters (hidden newlines, tabs): the name is echoed back to the model.
          .regex(/^[^\p{C}]+$/u, "Names can't contain control characters such as newlines.")
          .describe("The person's name, for example 'Ayesha'."),
      }),
      outputSchema: z.object({
        greeting: z.string().describe("The greeting text."),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time in a timezone. Use this when the user asks what time " +
        "or date it is somewhere. Defaults to UTC when no timezone is given.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1, "Timezone can't be empty; leave it out to use UTC.")
          .max(64, "Timezone names are at most 64 characters.")
          // IANA names only use these characters (e.g. America/Argentina/Buenos_Aires, Etc/GMT+5).
          // Anything else is rejected before it can be echoed back to the model.
          .regex(/^[A-Za-z0-9_+\-/]+$/, "Use an IANA timezone name such as 'Asia/Karachi' or 'UTC'.")
          .optional()
          .describe("An IANA timezone name such as 'Asia/Karachi' or 'Europe/London'. Defaults to 'UTC'."),
      }),
      outputSchema: z.object({
        timezone: z.string().describe("The timezone used."),
        iso: z.string().describe("The current instant in ISO 8601 (UTC)."),
        display: z.string().describe("The local date and time, human readable."),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false, // the answer changes every second
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const zone = timezone ?? "UTC";
      const now = new Date();
      let display: string;
      try {
        display = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "short",
        }).format(now);
      } catch {
        // Intl throws a RangeError for unknown zones. Return a recoverable
        // error the model can act on instead of crashing the request.
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone '${zone}'. Use an IANA name such as 'Asia/Karachi' or 'UTC'.`,
            },
          ],
        };
      }
      return {
        content: [{ type: "text", text: `It is ${display} in ${zone}.` }],
        structuredContent: { timezone: zone, iso: now.toISOString(), display },
      };
    },
  );

  return server;
}
