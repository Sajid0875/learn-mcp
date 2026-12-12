import { env } from 'cloudflare:workers';
import { beforeAll,afterAll,describe,it,expect } from 'vitest';
import { createFixture } from '../scripts/test-fixture';
import { questionSchema } from '../src/sales';
import { signUp,callAs,type TestUser } from './helpers';

const testEnv=env as unknown as Env & {TEST_DATABASE_ADMIN_URL:string;TEST_SALES_SQL:string[]};
// Without a disposable Postgres these end-to-end tenant tests cannot run. Say so
// loudly rather than letting a green `npm test` look like full coverage; the
// recorded `npm run test:db` and TEST_DATABASE_ADMIN_URL runs are in NOTES.md.
if(!testEnv.TEST_DATABASE_ADMIN_URL) console.warn('SKIPPED: Workers+Postgres tenant suite (set TEST_DATABASE_ADMIN_URL to run it).');
describe.skipIf(!testEnv.TEST_DATABASE_ADMIN_URL)('production MCP through Workers and Postgres',()=>{
  let f:Awaited<ReturnType<typeof createFixture>>;
  let alice:TestUser,bob:TestUser;
  const original=env.HYPERDRIVE_SHARED;
  beforeAll(async()=>{
    f=await createFixture(testEnv.TEST_DATABASE_ADMIN_URL,testEnv.TEST_SALES_SQL);
    // Production receives this URL ONLY from the actual Hyperdrive binding.
    env.HYPERDRIVE_SHARED={...original,connectionString:f.connector};
    alice=await signUp('ProductionAlice');bob=await signUp('ProductionBob');
    await f.seed(alice.orgId);await f.seed(bob.orgId);
  },30000);
  afterAll(async()=>{env.HYPERDRIVE_SHARED=original;if(f)await f.cleanup();});
  it('reads the live schema, reports and comparisons for its company',async()=>{
    const schema=await callAs(alice,'describe_schema',{});
    expect(schema.isError).not.toBe(true);expect(schema.structuredContent?.tables).toHaveLength(5);
    for(const question of questionSchema.options) {
      for(const name of ['answer_business_question','compare_designs']) {
        const result=await callAs(alice,name,{question});expect(result.isError,name+question).not.toBe(true);
      }
    }
    const report=await callAs(alice,'get_sales_summary',{groupBy:'month'});
    expect(report.structuredContent?.rows[0]).toEqual({label:'2025-01',metric:'600.00'});
    const products=await callAs(alice,'list_products',{limit:2});
    expect(products.isError).not.toBe(true);
    expect(products.structuredContent?.products[0]).toEqual({productId:1,name:expect.any(String),category:expect.any(String),catalogPrice:'40.00',currency:'USD'});
    const rest=await callAs(alice,'list_products',{afterId:products.structuredContent?.nextAfterId});
    expect(rest.structuredContent?.products[0].productId).toBeGreaterThan(products.structuredContent?.products[1].productId);
    const customers=await callAs(alice,'list_customers',{});
    expect(customers.structuredContent?.customers).toHaveLength(3);
    expect(JSON.stringify(customers)).not.toContain('@'); // no emails
    expect(products.content?.[0]?.text?.startsWith('{')).toBe(false); // compact text, not repeated JSON
    const members=await callAs(alice,'list_company_members',{});
    expect(members.isError).not.toBe(true);expect(JSON.stringify(members)).not.toContain(bob.email);
  });
  it('pages with signed cursors and rejects use from another company',async()=>{
    const first=await callAs(alice,'list_orders',{limit:2});
    expect(first.isError).not.toBe(true);expect(first.structuredContent?.orders).toHaveLength(2);
    const cursor=first.structuredContent?.nextCursor;
    expect(typeof cursor).toBe('string');
    const second=await callAs(alice,'list_orders',{limit:2,cursor});
    expect(second.isError).not.toBe(true);
    expect(second.structuredContent?.orders[0].orderId).not.toBe(first.structuredContent?.orders[0].orderId);
    expect((await callAs(bob,'list_orders',{limit:2,cursor})).isError).toBe(true);
  });
  it('creates an order atomically and returns the same one after retry',async()=>{
    const args={requestId:crypto.randomUUID(),customerId:1,orderedOn:'2026-12-08',items:[{productId:1,quantity:2}]};
    const created=await callAs(alice,'create_order',args);
    expect(created.isError).not.toBe(true);expect(created.structuredContent?.total).toBe('80.00');
    const retry=await callAs(alice,'create_order',args);
    expect(retry.structuredContent?.orderId).toBe(created.structuredContent?.orderId);expect(retry.structuredContent?.replayed).toBe(true);
    const mine=await callAs(alice,'list_orders',{startDate:'2026-01-01'});
    expect(mine.structuredContent?.orders).toHaveLength(1);
    const other=await callAs(bob,'list_orders',{startDate:'2026-01-01'});
    expect(other.structuredContent?.orders).toEqual([]);
    const foreign=await callAs(alice,'create_order',{...args,requestId:crypto.randomUUID(),customerId:99999});
    expect(foreign.isError).toBe(true);expect(JSON.stringify(foreign)).not.toContain('postgresql');
  });
});
