import type { McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension, skillEntry, type SkillSource } from "@modelcontextprotocol/server/ext/skills";
import type { Identity } from "../identity";
import type { CompanyPlaybook } from "../playbook";
import { MONTHLY_SALES_REVIEW_FILES } from "./monthly-sales-review";
import { renderCompanyPlaybook } from "./company-playbook";

// Skills over MCP (step 10), served with the SDK's Skills extension
// (@modelcontextprotocol/server/ext/skills) rather than hand-written
// skills/list and skills/get handlers. The extension owns the wire format,
// digests and approval plumbing; what stays ours is the decision the step
// is about: which skills each caller may see, and the cache scope.
//
// A fresh server is built per request for one verified identity, so this
// source closes over that identity. There is no company parameter to
// forge: list, get and read can only ever build the shared skill plus
// this caller's own company-playbook, from this caller's settings.
// Per-company results depend on the caller, so the cache hint is
// cacheScope "private" with ttlMs 0: no shared cache may hand one
// company's list or playbook to another, and an admin edit (which changes
// the playbook file's digest) is visible on the very next call.
//
// Skill files are deliberately not in resources/list (no listResources):
// that list keeps holding only the three static widget pages. Clients
// that support the extension discover skills through skills/list; a
// client without it still gets every tool, whose descriptions stand alone.

export const SHARED_SKILL_URI = "skill://monthly-sales-review/SKILL.md";
export const PLAYBOOK_SKILL_URI = "skill://company-playbook/SKILL.md";

export type PlaybookLoader = () => Promise<CompanyPlaybook>;

export function createSkillSource(identity: Identity, loadPlaybook: PlaybookLoader): SkillSource {
  // One load per request, shared by list/get/read within it.
  let playbookPromise: Promise<CompanyPlaybook> | undefined;
  const playbookFiles = async (): Promise<Record<string, string>> => {
    playbookPromise ??= loadPlaybook();
    const playbook = await playbookPromise;
    return { "SKILL.md": renderCompanyPlaybook(identity.companyName, playbook) };
  };

  const entries = async () => [
    await skillEntry("monthly-sales-review", MONTHLY_SALES_REVIEW_FILES),
    await skillEntry("company-playbook", await playbookFiles()),
  ];

  return {
    async list() {
      return { skills: await entries() };
    },
    async get(uri) {
      // Exact URIs only: the playbook URI names no company, so there is
      // nothing to guess into another tenant. Anything else is not served.
      return (await entries()).find(entry => entry.uri === uri);
    },
    async read(uri) {
      if (uri.startsWith("skill://monthly-sales-review/")) {
        const path = uri.slice("skill://monthly-sales-review/".length);
        const text = MONTHLY_SALES_REVIEW_FILES[path];
        return text === undefined ? undefined : { text, mimeType: "text/markdown" };
      }
      if (uri === PLAYBOOK_SKILL_URI) {
        const files = await playbookFiles();
        return { text: files["SKILL.md"] as string, mimeType: "text/markdown" };
      }
      return undefined;
    },
  };
}

export function attachSkills(server: McpServer, identity: Identity, loadPlaybook: PlaybookLoader): void {
  new SkillsExtension({
    source: createSkillSource(identity, loadPlaybook),
    cacheHint: { ttlMs: 0, cacheScope: "private" },
    // Our skill text is fixed or rendered from validated settings, so a
    // warning means a bug: fail the skills call rather than serve a
    // malformed skill. Tools are separate requests and keep working.
    strict: true,
    onWarning: warning => console.error(JSON.stringify({ event: "skill_warning", path: warning.path })),
  }).attach(server);
}

// The digest update_company_playbook reports back, so the admin can see
// that the skill content (and therefore the approval) changed.
export async function playbookDigest(companyName: string, playbook: CompanyPlaybook): Promise<string> {
  const entry = await skillEntry("company-playbook", {
    "SKILL.md": renderCompanyPlaybook(companyName, playbook),
  });
  const file = entry.resources === "dynamic" ? undefined
    : entry.resources.find(resource => resource.uri === PLAYBOOK_SKILL_URI);
  if (!file) throw new Error("playbook skill entry has no SKILL.md digest");
  return file.digest;
}
