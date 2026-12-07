import type { cimd } from "@better-auth/cimd";

// The fetch signature the CIMD plugin expects, taken from its own options so
// we don't import a package we don't depend on directly.
type ClientMetadataResourceFetch = Parameters<typeof cimd>[0]["fetchClientMetadataResource"];

// The fetcher Better Auth's CIMD plugin uses to download a client's Client ID
// Metadata Document (for example https://chatgpt.com/oauth/client.json) and
// any jwks_uri it names. The plugin asks the application for this function
// because the safe way to fetch depends on the runtime.
//
// On Cloudflare Workers, outgoing fetch() can't reach private networks or
// this account's other Workers by IP, and we can't pin DNS ourselves. So this
// fetcher adds what we *can* enforce here:
//   - https only, on a normal port, with no username or password in the URL;
//   - no IP-literal or localhost hosts (a client_id must be a real domain);
//   - never follow a redirect: 301, 302, 303, 307 and 308 are refused, so a
//     trusted-looking URL can't bounce the fetch somewhere else;
//   - 304 Not Modified is let through, because the plugin revalidates its
//     cached document with If-None-Match and expects 304 back.
// The plugin itself adds the size limit (5 KB), a timeout and JSON checks.

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class MetadataFetchRefused extends Error {}

function isIpLiteral(hostname: string): boolean {
  // IPv6 literals arrive in brackets; IPv4 is four dotted numbers.
  return hostname.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

export function checkMetadataUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new MetadataFetchRefused("Metadata URL is not a valid URL");
  }
  if (url.protocol !== "https:") throw new MetadataFetchRefused("Metadata URL must use https");
  if (url.username || url.password) throw new MetadataFetchRefused("Metadata URL must not contain credentials");
  if (url.port && url.port !== "443") throw new MetadataFetchRefused("Metadata URL must use the default https port");
  const host = url.hostname.toLowerCase();
  if (isIpLiteral(host)) throw new MetadataFetchRefused("Metadata URL must use a domain name, not an IP address");
  if (host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) {
    throw new MetadataFetchRefused("Metadata URL must be a public domain");
  }
  return url;
}

// `fetchImpl` is only swapped in tests, to play back redirect and 304 replies.
export function createMetadataFetcher(fetchImpl: typeof fetch = fetch): ClientMetadataResourceFetch {
  return async (input, init) => {
    const href = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    const url = checkMetadataUrl(href);
    // Keep everything the plugin sent (If-None-Match, its timeout signal),
    // from a Request or from init, but always with redirect "manual".
    const request = new Request(input instanceof Request ? input : url.href, { ...init, redirect: "manual" });
    const response = await fetchImpl(request);
    if (REDIRECT_STATUSES.has(response.status)) {
      await response.body?.cancel();
      throw new MetadataFetchRefused(`Metadata URL answered with a redirect (HTTP ${response.status}); redirects are not followed`);
    }
    return response;
  };
}

export const fetchClientMetadataResource = createMetadataFetcher();
