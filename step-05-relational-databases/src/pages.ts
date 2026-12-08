import type { OAuthClientInfo } from "./companies";

// The two pages the OAuth flow needs, served by this Worker:
//   /sign-in  Better Auth sends the browser here when nobody is signed in.
//   /consent  then here, to ask "allow <app> to use Stockroom as you?".
// The sign-in page is static. The consent page is filled in on the server
// from what we stored about the app (its name, where it sends you back, and
// whether it proved its identity), so a phishing app can't hide behind a
// random ID. Every stored or client-supplied value is HTML-escaped. A
// per-response nonce lets only our own inline script and style run
// (Content-Security-Policy), and frame-ancestors 'none' stops another site
// from framing the Allow button (clickjacking).

const STYLE = `
  body { font-family: system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; }
  h1 { font-size: 1.4rem; } label { display: block; margin-top: .8rem; font-size: .9rem; }
  input { width: 100%; box-sizing: border-box; padding: .5rem; margin-top: .25rem; font-size: 1rem; }
  button { margin-top: 1rem; padding: .55rem 1rem; font-size: 1rem; cursor: pointer; }
  .muted { color: #59636e; font-size: .9rem; } .error { color: #b42318; } code { word-break: break-all; }
  [hidden] { display: none; }`;

// Rebuilds the signed OAuth query from this page's URL, so Better Auth can
// verify it and continue the authorization after sign-in or consent. Same
// logic as Better Auth's own client plugin (oauthProviderClient).
const SIGNED_QUERY_JS = `
  function signedOAuthQuery() {
    const params = new URLSearchParams(location.search);
    if (!params.has("sig")) return undefined;
    const names = new Set(params.getAll("ba_param"));
    if (names.size === 0) return undefined;
    const out = new URLSearchParams();
    for (const [key, value] of params.entries()) {
      if (key === "sig" || key === "ba_param" || names.has(key)) out.append(key, value);
    }
    return out.toString();
  }
  async function post(path, body) {
    const res = await fetch("/api/auth" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ ...body, oauth_query: signedOAuthQuery() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error_description || "Something went wrong. Try again.");
    return data;
  }
  function show(id, text) { const el = document.getElementById(id); el.textContent = text; el.hidden = !text; }`;

const SIGN_IN_BODY = `
  <h1>Sign in to Stockroom</h1>
  <p class="muted">Sign in to connect your AI app to your Stockroom sales.</p>
  <form id="form">
    <label id="name-row" hidden>Your name <input id="name" autocomplete="name" maxlength="80"></label>
    <label>Email <input id="email" type="email" autocomplete="email" required maxlength="200"></label>
    <label>Password <input id="password" type="password" autocomplete="current-password" required minlength="10" maxlength="128"></label>
    <button id="submit" type="submit">Sign in</button>
  </form>
  <p class="error" id="error" hidden></p>
  <p class="muted"><a href="#" id="toggle">New here? Create an account</a></p>`;

const SIGN_IN_JS = `
  let signingUp = false;
  document.getElementById("toggle").addEventListener("click", (e) => {
    e.preventDefault();
    signingUp = !signingUp;
    document.getElementById("name-row").hidden = !signingUp;
    document.getElementById("name").required = signingUp;
    document.getElementById("password").autocomplete = signingUp ? "new-password" : "current-password";
    document.getElementById("submit").textContent = signingUp ? "Create account" : "Sign in";
    e.target.textContent = signingUp ? "Already have an account? Sign in" : "New here? Create an account";
  });
  document.getElementById("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    show("error", "");
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    try {
      const data = signingUp
        ? await post("/sign-up/email", { name: document.getElementById("name").value.trim(), email, password })
        : await post("/sign-in/email", { email, password });
      if (data.url) location.href = data.url;
      else show("error", "Signed in. You can close this tab and return to your AI app.");
    } catch (err) { show("error", err.message); }
  });`;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

// Where the app sends you back to: the host for web addresses, the scheme for
// a desktop app's custom link (e.g. cursor://).
function returnPlaces(uris: string[]): string {
  const places = new Set(
    uris.map((uri) => {
      try {
        const url = new URL(uri);
        return url.host ? url.host : `${url.protocol} (an app on your computer)`;
      } catch {
        return "an unknown place";
      }
    }),
  );
  return [...places].join(", ") || "nowhere";
}

export type ConsentDetails = {
  client: OAuthClientInfo | null;
  company: { name: string } | null;
  scope: string;
};

function consentBody({ client, company, scope }: ConsentDetails): string {
  if (!client || client.disabled) {
    return `<h1>This sign-in link isn't valid</h1>
  <p>The app asking for access isn't registered with Stockroom, or its access was turned off. Close this tab and connect again from your AI app.</p>`;
  }
  const name = escapeHtml(client.name || "An unnamed app");
  // A CIMD client's ID is the https URL of its own metadata document, which we
  // fetched from that domain: the domain vouches for the app. A self-registered
  // (DCR) app only told us its name, so we say that plainly.
  let identity: string;
  if (client.discovery === "cimd") {
    let domain = "its website";
    try {
      domain = new URL(client.clientId).host;
    } catch {}
    identity = `<p class="muted">Identified by <strong>${escapeHtml(domain)}</strong>.</p>`;
  } else {
    identity = `<p class="error">This app registered itself and its name is not verified. Only allow it if you started connecting it yourself just now.</p>`;
  }
  return `
  <h1>Allow access?</h1>
  <p><strong>${name}</strong> wants to use Stockroom as you, in <strong>${escapeHtml(company?.name ?? "your company")}</strong>.</p>
  ${identity}
  <p class="muted">After you allow it, you go back to: <code>${escapeHtml(returnPlaces(client.redirectUris))}</code></p>
  <p class="muted">Requested access: ${escapeHtml(scope || "(none)")}. It will be able to read your company's sales reports and database design.</p>
  <button id="allow" type="button">Allow</button>
  <button id="deny" type="button">Deny</button>
  <p class="error" id="error" hidden></p>`;
}

const CONSENT_JS = `
  async function decide(accept) {
    show("error", "");
    try {
      const data = await post("/oauth2/consent", { accept });
      if (data.url) location.href = data.url;
    } catch (err) { show("error", err.message); }
  }
  document.getElementById("allow")?.addEventListener("click", () => decide(true));
  document.getElementById("deny")?.addEventListener("click", () => decide(false));`;

function page(title: string, body: string, script: string): Response {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style nonce="${nonce}">${STYLE}</style></head>
<body>${body}<script nonce="${nonce}">${SIGNED_QUERY_JS}${script}</script></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    },
  });
}

export const signInPage = () => page("Sign in · Stockroom", SIGN_IN_BODY, SIGN_IN_JS);
export const consentPage = (details: ConsentDetails) => page("Allow access · Stockroom", consentBody(details), CONSENT_JS);
