import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { beforeAll,afterAll,describe,it,expect } from 'vitest';
import { createFixture } from '../scripts/test-fixture';
import { withDatabase,forTenant,tenantTransaction } from '../src/database';
import { createOrder,createInput,listOrders,listInput,salesSummary,summaryInput } from '../src/orders';
import { listCustomers,listProducts,catalogInput } from '../src/catalog';
import { answer,compare,questionSchema,reportInput } from '../src/sales';
import { migrate } from '../scripts/migrate';

const admin=process.env.TEST_DATABASE_ADMIN_URL;
if(!admin) throw new Error('Set TEST_DATABASE_ADMIN_URL to a disposable Postgres cluster with CREATEDB and CREATEROLE.');
let f:Awaited<ReturnType<typeof createFixture>>;
const a={orgId:'company-a',userId:'alice',role:'admin' as const,companyName:'A'};
const b={...a,orgId:'company-b',userId:'bob'};
const input=()=>createInput.parse({requestId:randomUUID(),customerId:1,orderedOn:'2026-12-08',items:[{productId:1,quantity:2},{productId:2,quantity:1}]});
const run=<T>(ctx:typeof a,fn:Parameters<typeof forTenant<T>>[2],readOnly=true)=>forTenant({connectionString:f.connector},ctx,fn,readOnly);
let tables:{schema:string;name:string}[]=[];
beforeAll(async()=>{
  f=await createFixture(admin);await f.seed(a.orgId);await f.seed(b.orgId);
  await tenantTransaction(f.owner,b.orgId,c=>c.query("UPDATE customers SET name='Only B' WHERE org_id=$1",[b.orgId]),false);
  tables=await withDatabase(f.owner,async c=>(await c.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE n.nspname IN ('public','staging') AND c.relkind='r' AND a.attname='org_id' ORDER BY 1,2`)).rows);
},30000);
afterAll(async()=>{if(f)await f.cleanup();});

async function readMatrix() {
  for(const t of tables) {
    // Tables the connector has no SELECT on (the 1NF/2NF teaching tables since
    // migration 006) must refuse outright; readable ones must show only A's rows.
    const readable=(await withDatabase(f.connector,c=>c.query('SELECT has_table_privilege(current_user,$1,\'SELECT\') AS ok',[`"${t.schema}"."${t.name}"`]))).rows[0].ok;
    if(!readable) {
      await expect(run(a,c=>c.query(`SELECT org_id FROM "${t.schema}"."${t.name}"`)),`${t.schema}.${t.name}`).rejects.toMatchObject({code:'42501'});
      continue;
    }
    await run(a,async c=>{
      const rows=await c.query(`SELECT org_id FROM "${t.schema}"."${t.name}"`);
      expect(rows.rows.every(r=>r.org_id===a.orgId),`${t.schema}.${t.name}`).toBe(true);
    });
    await withDatabase(f.connector,async c=>{
      expect((await c.query(`SELECT org_id FROM "${t.schema}"."${t.name}"`)).rows,`${t.schema}.${t.name} without tenant`).toEqual([]);
    });
  }
}
async function writeMatrix() {
  for(const table of ['customers','categories','products','orders','order_items','order_counters']) {
    // Clone one legitimate A row under a foreign org and a fresh primary key.
    // The explicit policy check runs before a possible foreign-key check.
    await expect(run(a,async c=>{
      const rows=await c.query(`SELECT * FROM ${table} WHERE org_id=$1 LIMIT 1`,[a.orgId]);
      if(!rows.rowCount) throw new Error('Matrix requires a seeded row');
      const row={...rows.rows[0],org_id:'intruder-'+randomUUID()};
      const columns=Object.keys(row);
      await c.query(`INSERT INTO ${table}(${columns.map(n=>`"${n}"`).join(',')}) VALUES(${columns.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(row));
    },false),table).rejects.toMatchObject({code:'42501'});
  }
}

describe('production data access',()=>{
  it('uses a connector without bypass, memberships, schema or truncate privileges',async()=>{
    await withDatabase(f.connector,async c=>{
      const role=(await c.query('SELECT rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname=current_user')).rows[0];
      expect(role).toEqual({rolsuper:false,rolbypassrls:false,rolcreaterole:false});
      expect((await c.query("SELECT has_schema_privilege(current_user,'public','CREATE') AS allowed")).rows[0].allowed).toBe(false);
      // Least privilege (migration 006): read the catalog, insert orders, never update or delete business rows.
      const can=async(table:string,privilege:string)=>(await c.query('SELECT has_table_privilege(current_user,$1,$2) AS ok',[table,privilege])).rows[0].ok;
      for(const table of ['customers','categories','products','orders','order_items']) {
        expect(await can(table,'UPDATE'),table+' UPDATE').toBe(false);
        expect(await can(table,'DELETE'),table+' DELETE').toBe(false);
      }
      for(const table of ['customers','categories','products']) expect(await can(table,'INSERT'),table+' INSERT').toBe(false);
      for(const table of ['orders','order_items','order_counters']) expect(await can(table,'INSERT'),table+' INSERT').toBe(true);
      expect(await can('staging.flat_sales','SELECT')).toBe(true);
      expect(await can('staging.sales_1nf','SELECT')).toBe(false);
    });
    await expect(withDatabase(f.connector,c=>c.query('TRUNCATE orders CASCADE'))).rejects.toMatchObject({code:'42501'});
    await expect(tenantTransaction(f.owner,a.orgId,c=>c.query('TRUNCATE orders CASCADE'),false)).rejects.toMatchObject({code:'42501'});
    await expect(forTenant({connectionString:f.owner},a,c=>c.query('SELECT 1'))).rejects.toThrow('UNSAFE_CONNECTOR_ROLE');
  });
  it('keeps migrations repeatable and FORCE/policies on every business table',async()=>{
    await withDatabase(f.owner,migrate);
    expect(tables).toHaveLength(11);
    await withDatabase(f.owner,async c=>{
      const rows=await c.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid IN
        (SELECT attrelid FROM pg_attribute WHERE attname='org_id') AND relkind='r' AND relnamespace IN ('public'::regnamespace,'staging'::regnamespace)`);
      expect(rows.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity)).toBe(true);
      expect((await c.query('SELECT org_id FROM customers')).rows).toEqual([]);
    });
  });
  it('pages without duplicates and binds cursors to caller and filters',async()=>{
    let cursor:string|undefined;const ids:number[]=[];
    do {
      const page=await run(a,c=>listOrders(c,a,listInput.parse({limit:7,cursor}),'test-secret'));
      ids.push(...page.orders.map(o=>o.orderId));cursor=page.nextCursor;
      if(cursor) {
        await expect(run(b,c=>listOrders(c,b,listInput.parse({limit:7,cursor}),'test-secret'))).rejects.toThrow('cursor');
        await expect(run(a,c=>listOrders(c,a,listInput.parse({limit:7,cursor,customerId:2}),'test-secret'))).rejects.toThrow('cursor');
      }
    }while(cursor);
    expect(ids).toHaveLength(36);expect(new Set(ids).size).toBe(36);
    const filtered=await run(a,c=>listOrders(c,a,listInput.parse({customerId:1,productId:2}),'test-secret'));
    expect(filtered.orders).toHaveLength(12);
    const summary=await run(a,c=>salesSummary(c,a,summaryInput.parse({groupBy:'month'})));
    expect(summary.rows[0]).toEqual({label:'2025-01',metric:'600.00'});
  });
  it('creates atomically at catalog prices, retries safely, and keeps old sale prices',async()=>{
    const args=input();
    const created=await run(a,c=>createOrder(c,a,args),false);
    expect(created.total).toBe('110.00');
    expect(await run(a,c=>createOrder(c,a,args),false)).toEqual({...created,replayed:true});
    await expect(run(a,c=>createOrder(c,a,{...args,customerId:2}),false)).rejects.toThrow('different arguments');
    // The connector cannot change prices any more (migration 006); the owner does.
    await tenantTransaction(f.owner,a.orgId,c=>c.query('UPDATE products SET catalog_price=999 WHERE org_id=$1 AND product_id=1',[a.orgId]),false);
    await expect(run(a,c=>c.query('UPDATE products SET catalog_price=1 WHERE org_id=$1',[a.orgId]),false)).rejects.toMatchObject({code:'42501'});
    const saved=await run(a,c=>c.query('SELECT unit_price FROM order_items WHERE org_id=$1 AND order_id=$2 ORDER BY line_no',[a.orgId,created.orderId]));
    expect(saved.rows.map(r=>r.unit_price)).toEqual(['40.00','30.00']);
    const count=async()=>run(a,c=>c.query('SELECT count(*)::integer AS n FROM orders WHERE org_id=$1',[a.orgId]));
    const before=(await count()).rows[0].n;
    // Deliberate post-insert failure proves the entire transaction rolls back.
    await expect(run(a,async c=>{await createOrder(c,a,input());throw new Error('after lines');},false)).rejects.toThrow('after lines');
    expect((await count()).rows[0].n).toBe(before);
    const parallel=await Promise.all([run(a,c=>createOrder(c,a,input()),false),run(a,c=>createOrder(c,a,input()),false)]);
    expect(parallel[0].orderId).not.toBe(parallel[1].orderId);
  });
  it('pages the catalog by ID for the caller company only',async()=>{
    const first=await run(a,c=>listProducts(c,a,catalogInput.parse({limit:2})));
    expect(first.products.map(p=>p.productId)).toEqual([1,2]);
    expect(first.nextAfterId).toBe(2);
    const rest=await run(a,c=>listProducts(c,a,catalogInput.parse({afterId:first.nextAfterId})));
    expect(rest.products.map(p=>p.productId)).toEqual([3]);
    expect(rest.nextAfterId).toBeUndefined();
    const customersA=await run(a,c=>listCustomers(c,a,catalogInput.parse({})));
    const customersB=await run(b,c=>listCustomers(c,b,catalogInput.parse({})));
    expect(JSON.stringify(customersA)).not.toContain('Only B');
    expect(JSON.stringify(customersB)).toContain('Only B');
  });
  it('fails closed across every business table and every report',async()=>{
    await run(a,c=>createOrder(c,a,input()),false); // Ensures order_counters has a matrix row.
    await readMatrix();await writeMatrix();
    for(const question of questionSchema.options) {
      const report=await run(a,c=>compare(c,a.orgId,reportInput.parse({question})));
      expect(JSON.stringify(report)).not.toContain('Only B');
    }
    for(const ctx of [a,b]) {
      const report=await run(ctx,c=>salesSummary(c,ctx,summaryInput.parse({groupBy:'customer'})));
      expect(JSON.stringify(report).includes('Only B')).toBe(ctx===b);
    }
  });
  it('resets the company when a pooled session commits or rolls back',async()=>{
    await withDatabase(f.connector,async c=>{
      for(const end of ['COMMIT','ROLLBACK']) {
        await c.query('BEGIN');await c.query("SELECT set_config('app.tenant_id',$1,true)",[a.orgId]);
        expect((await c.query('SELECT org_id FROM customers')).rowCount).toBe(3);
        await c.query(end);expect((await c.query('SELECT org_id FROM customers')).rows).toEqual([]);
      }
    });
  });
  it('detects a planted WITH CHECK true policy, then restores it',async()=>{
    // Planted on orders: since migration 006 it is the business table the
    // connector can still INSERT into, so only the policy stands in the way.
    await withDatabase(f.owner,c=>c.query('ALTER POLICY tenant_isolation ON orders WITH CHECK (true)'));
    try { await expect(writeMatrix()).rejects.toThrow(); }
    finally { await withDatabase(f.owner,c=>c.query("ALTER POLICY tenant_isolation ON orders WITH CHECK (org_id=current_setting('app.tenant_id',true))")); }
    await writeMatrix();
  });
  it('detects an omitted tenant transaction as a missing own-company result',async()=>{
    const expected=async(outside:boolean)=>{
      const result=outside
        ? await withDatabase(f.connector,c=>answer(c,a.orgId,reportInput.parse({question:'monthly_revenue'})))
        : await run(a,c=>answer(c,a.orgId,reportInput.parse({question:'monthly_revenue'})));
      expect(result.rows[0]).toEqual({label:'2025-01',metric:'600.00'});
    };
    await expect(expected(true)).rejects.toThrow();await expected(false);
  });
  it('shows RLS masks a missing WHERE while a bypass-role query check catches it',async()=>{
    // Mutate the real answer_business_question SQL, while still executing it
    // on Postgres. This is fault injection, not a mock SQL result.
    const removeFilter=(c:Client)=>{
      const mutant=Object.create(c) as Client;
      mutant.query=((text:string,values?:unknown[])=>c.query(text.replace('WHERE o.org_id=$1','WHERE $1::text IS NOT NULL'),values)) as Client['query'];
      return mutant;
    };
    const args=reportInput.parse({question:'monthly_revenue'});
    const normal=await run(a,c=>answer(c,a.orgId,args));
    const hidden=await run(a,c=>answer(removeFilter(c),a.orgId,args));
    expect(hidden).toEqual(normal); // Data checks alone cannot expose this bug.
    const adminUrl=new URL(admin);adminUrl.pathname=new URL(f.owner).pathname;
    const check=async(mutated:boolean)=>withDatabase(adminUrl.href,async c=>{
      const result=await answer(mutated?removeFilter(c):c,a.orgId,args);
      expect(result).toEqual(normal);
    });
    await expect(check(true)).rejects.toThrow();await check(false);
  });
  it('checks actual report, summary, list and write queries with RLS bypassed',async()=>{
    const bypass=new URL(admin);bypass.pathname=new URL(f.owner).pathname;
    for(const question of questionSchema.options) {
      const args=reportInput.parse({question});
      const normal=await run(a,c=>compare(c,a.orgId,args));
      const unprotected=await tenantTransaction(bypass.href,a.orgId,c=>compare(c,a.orgId,args));
      expect(unprotected,question).toEqual(normal);
    }
    for(const groupBy of ['month','product','customer']) {
      const args=summaryInput.parse({groupBy});
      expect(await tenantTransaction(bypass.href,a.orgId,c=>salesSummary(c,a,args))).toEqual(await run(a,c=>salesSummary(c,a,args)));
    }
    const catalogArgs=catalogInput.parse({limit:50});
    expect(await tenantTransaction(bypass.href,a.orgId,c=>listCustomers(c,a,catalogArgs))).toEqual(await run(a,c=>listCustomers(c,a,catalogArgs)));
    expect(await tenantTransaction(bypass.href,a.orgId,c=>listProducts(c,a,catalogArgs))).toEqual(await run(a,c=>listProducts(c,a,catalogArgs)));
    const args=listInput.parse({limit:50,customerId:1,productId:2});
    expect(await tenantTransaction(bypass.href,a.orgId,c=>listOrders(c,a,args,'test-secret'))).toEqual(await run(a,c=>listOrders(c,a,args,'test-secret')));
    await tenantTransaction(f.owner,b.orgId,async c=>{
      await c.query("INSERT INTO customers VALUES($1,999,'Foreign','foreign@example.test','Other')",[b.orgId]);
      await c.query("INSERT INTO products VALUES($1,999,'Foreign',1,12)",[b.orgId]);
    },false);
    const errors=[];
    for(const customerId of [999,123456]) {
      try { await tenantTransaction(bypass.href,a.orgId,c=>createOrder(c,a,{...input(),customerId}),false); }
      catch(error) { errors.push((error as Error).message); }
    }
    expect(errors).toHaveLength(2);expect(errors[0]).toBe(errors[1]);
    await expect(tenantTransaction(bypass.href,a.orgId,c=>createOrder(c,a,{...input(),items:[{productId:999,quantity:1}]}),false)).rejects.toThrow('not found');
  });
  it('refuses accessible security-definer functions and unsafe views',async()=>{
    await withDatabase(f.owner,async c=>{
      await c.query("CREATE FUNCTION public.unsafe_test() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'");
      await c.query('GRANT EXECUTE ON FUNCTION public.unsafe_test() TO stockroom_step06_connector');
    });
    try { await expect(run(a,c=>c.query('SELECT 1'))).rejects.toThrow('UNSAFE_DATABASE_OBJECT'); }
    finally { await withDatabase(f.owner,c=>c.query('DROP FUNCTION public.unsafe_test()')); }
    for(const kind of ['VIEW','MATERIALIZED VIEW']) {
      await withDatabase(f.owner,async c=>{
        await c.query(`CREATE ${kind} public.unsafe_view AS SELECT * FROM customers`);
        await c.query('GRANT SELECT ON public.unsafe_view TO stockroom_step06_connector');
      });
      try { await expect(run(a,c=>c.query('SELECT 1'))).rejects.toThrow('UNSAFE_DATABASE_OBJECT'); }
      finally { await withDatabase(f.owner,c=>c.query(`DROP ${kind} public.unsafe_view`)); }
    }
    expect((await run(a,c=>c.query('SELECT 1 AS ok'))).rows[0].ok).toBe(1);
  });
});
