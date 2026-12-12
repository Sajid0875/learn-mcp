-- Control-plane data lives with Better Auth, not in a routed business database.
-- A row assigns an already-authorized organization to a fixed routing tier; it
-- never authorizes a user or supplies an organization ID to a request.
CREATE TABLE IF NOT EXISTS tenant_registry (
  organizationId TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('shared', 'enterprise')) DEFAULT 'shared',
  createdAt INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updatedAt INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
