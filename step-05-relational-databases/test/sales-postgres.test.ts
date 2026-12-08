import { env } from "cloudflare:workers";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { withDatabase } from "../src/database";
import { seedCompany } from "../scripts/seed";
import { questionSchema } from "../src/sales";
import { signUp, callAs, type TestUser } from "./helpers";

const testEnv = env as unknown as Env & { TEST_DATABASE_ADMIN_URL: string; TEST_SALES_SQL: string[] };
// Opt in with the same disposable Postgres used by test:db. Auth/contract
// tests run without it, but successful SQL calls must be verified with it.
describe.skipIf(!testEnv.TEST_DATABASE_ADMIN_URL)("MCP tools through Workers to real Postgres",()=>{
  const name=`step05_worker_${crypto.randomUUID().replaceAll('-','')}`;
  let created=false;
  let alice: TestUser, bob: TestUser;
  const original=env.DATABASE_URL;
  beforeAll(async()=>{
    const url=new URL(testEnv.TEST_DATABASE_ADMIN_URL); url.pathname=`/${name}`;
    await withDatabase(testEnv.TEST_DATABASE_ADMIN_URL,c=>c.query(`CREATE DATABASE "${name}"`)); created=true;
    env.DATABASE_URL=url.href;
    await withDatabase(env.DATABASE_URL,async c=>{ for(const sql of testEnv.TEST_SALES_SQL) await c.query(sql); });
    alice=await signUp('SalesAlice'); bob=await signUp('SalesBob');
    await withDatabase(env.DATABASE_URL,async c=>{
      await seedCompany(c,alice.orgId); await seedCompany(c,bob.orgId);
      await c.query("UPDATE customers SET name='Only Bob' WHERE org_id=$1",[bob.orgId]);
    });
  },20000);
  afterAll(async()=>{
    env.DATABASE_URL=original;
    if(created) await withDatabase(testEnv.TEST_DATABASE_ADMIN_URL,c=>c.query(`DROP DATABASE "${name}" WITH (FORCE)`));
  });
  it('returns the live schema and correct revenue through authenticated MCP',async()=>{
    const schema=await callAs(alice,'describe_schema',{});
    expect(schema.isError).not.toBe(true); expect(schema.structuredContent?.tables).toHaveLength(5);
    const revenue=await callAs(alice,'answer_business_question',{question:'monthly_revenue'});
    expect(revenue.isError).not.toBe(true);
    expect(revenue.structuredContent?.rows[0]).toEqual({label:'2025-01',metric:'600.00'});
  });
  it('keeps all ten reports and comparisons scoped to the token company',async()=>{
    for(const question of questionSchema.options) {
      const report=await callAs(alice,'compare_designs',{question});
      expect(report.isError,question).not.toBe(true);
      expect(report.structuredContent?.normalized.rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(report)).not.toContain('Only Bob');
    }
    const bobReport=await callAs(bob,'answer_business_question',{question:'best_customers'});
    expect(JSON.stringify(bobReport)).toContain('Only Bob');
  },20000);
});
