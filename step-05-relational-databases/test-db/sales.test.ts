import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withDatabase, readCompany } from "../src/database";
import { answer, compare, describeSchema, questionSchema, reportInput } from "../src/sales";
import { migrate } from "../scripts/migrate";
import { seedCompany } from "../scripts/seed";

// Requires a local/test-only admin URL. The suite creates and drops ONLY its
// own random database. Never point this at a production or shared Neon branch.
const admin = process.env.TEST_DATABASE_ADMIN_URL;
if (!admin) throw new Error("Set TEST_DATABASE_ADMIN_URL to a test-only Postgres with CREATEDB; this suite owns its database.");
const name = `step05_test_${randomUUID().replaceAll("-","")}`;
const url = new URL(admin); url.pathname=`/${name}`;
const database = url.href;
let created=false;
beforeAll(async()=>{
  await withDatabase(admin,c=>c.query(`CREATE DATABASE "${name}"`)); created=true;
  await withDatabase(database,migrate);
});
afterAll(async()=>{ if(created) await withDatabase(admin,c=>c.query(`DROP DATABASE "${name}" WITH (FORCE)`)); });
const input=(question: string)=>reportInput.parse({question});

describe("real Postgres migrations and reports",()=>{
  it("replays once and exposes live company-scoped composite keys",async()=>{
    await withDatabase(database,migrate);
    await withDatabase(database,async c=>{
      expect((await c.query("SELECT count(*)::int AS n FROM schema_migrations")).rows[0].n).toBe(4);
      expect((await c.query("SELECT count(*)::int AS n FROM staging.sales_1nf WHERE org_id='demo-stockroom'")).rows[0].n).toBe(108);
      const schema=await describeSchema(c);
      expect(schema.tables).toHaveLength(5);
      expect(schema.tables.find(t=>t.name==='order_items')?.keys.some(k=>k.definition.includes('FOREIGN KEY (org_id, product_id)'))).toBe(true);
    });
  });
  it("checks independently calculated revenue, quantities and average",async()=>{
    const report=await readCompany(database,'demo-stockroom',c=>answer(c,'demo-stockroom',input('monthly_revenue')));
    // January: rice quantities 2+3+4 at $38, plus 6 teas at $28 and 9 tapes at $10.
    expect(report.rows[0]).toEqual({label:'2025-01',metric:'600.00'});
    expect(report.rows).toHaveLength(12);
    const avg=await readCompany(database,'demo-stockroom',c=>answer(c,'demo-stockroom',reportInput.parse({question:'average_order_value',startDate:'2025-01-01',endDate:'2025-02-01'})));
    expect(avg.rows[0].metric).toBe('200.00');
  });
  it("executes all ten questions on both designs with bounded results",async()=>{
    for(const question of questionSchema.options) {
      const report=await readCompany(database,'demo-stockroom',c=>compare(c,'demo-stockroom',input(question)));
      expect(report.normalized.rows.length).toBeGreaterThan(0);
      if(question !== 'sales_by_city') expect(report.sameReturnedRows,question).toBe(true);
    }
    const page=await readCompany(database,'demo-stockroom',c=>answer(c,'demo-stockroom',{...input('monthly_revenue'),limit:1}));
    expect(page.rows).toHaveLength(1); expect(page.truncated).toBe(true);
  });
  it("reports the actual flat-city anomaly and a different city grouping",async()=>{
    const comparison=await readCompany(database,'demo-stockroom',c=>compare(c,'demo-stockroom',input('sales_by_city')));
    expect(comparison.conflictingCustomers).toEqual([{customerId:1,cities:['Karachi','Lahore']}]);
    expect(comparison.sameReturnedRows).toBe(false);
  });
  it("keeps company queries isolated and seed writes atomic",async()=>{
    await withDatabase(database,c=>seedCompany(c,'company-a'));
    await withDatabase(database,c=>seedCompany(c,'company-b'));
    await withDatabase(database,c=>c.query("UPDATE customers SET name='Only B' WHERE org_id='company-b'"));
    for(const question of questionSchema.options) {
      const report=await readCompany(database,'company-a',c=>compare(c,'company-a',input(question)));
      expect(JSON.stringify(report)).not.toContain('Only B');
      const empty=await readCompany(database,"missing' OR true --",c=>answer(c,"missing' OR true --",input(question)));
      expect(empty.rows.every(r=>Number(r.metric)===0)).toBe(true);
    }
    await expect(withDatabase(database,c=>seedCompany(c,'company-a'))).rejects.toThrow('already');
  });
  it("rejects cross-company foreign keys and invalid quantities",async()=>{
    await withDatabase(database,c=>c.query("INSERT INTO customers VALUES ('isolated',99,'Unique','unique@example.test','Karachi')"));
    await expect(withDatabase(database,c=>c.query("INSERT INTO orders VALUES ('company-a',9999,99,'2025-01-01')"))).rejects.toMatchObject({code:'23503'});
    await expect(withDatabase(database,c=>c.query("UPDATE order_items SET quantity=0 WHERE org_id='company-a'"))).rejects.toMatchObject({code:'23514'});
  });
  it("keeps historical revenue when the catalog changes and enforces read-only transactions",async()=>{
    const before=await readCompany(database,'company-a',c=>answer(c,'company-a',input('monthly_revenue')));
    await withDatabase(database,c=>c.query("UPDATE products SET catalog_price=999 WHERE org_id='company-a'"));
    const after=await readCompany(database,'company-a',c=>answer(c,'company-a',input('monthly_revenue')));
    expect(after).toEqual(before);
    await expect(readCompany(database,'company-a',c=>c.query("DELETE FROM orders"))).rejects.toMatchObject({code:'25006'});
  });
});
