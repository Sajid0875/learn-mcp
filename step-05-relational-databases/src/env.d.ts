// Secrets are not in wrangler.jsonc, so `wrangler types` can't see them.
// Declared here by name only; the value comes from `wrangler secret put`
// (deployed) or your own .dev.vars (local). Never commit a value.
// Declared twice on purpose: the generated global Env and Cloudflare.Env
// (used by `env` from cloudflare:workers) are separate interfaces.
interface Env {
  BETTER_AUTH_SECRET: string;
    DATABASE_URL: string;
}
declare namespace Cloudflare {
  interface Env {
    BETTER_AUTH_SECRET: string;
    DATABASE_URL: string;
  }
}
