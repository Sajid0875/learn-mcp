import { describe, expect, it } from "vitest";
import { call, mcp } from "./helpers";

describe("sales MCP contract",()=>{
  it("lists the sales, catalog and membership tools; only create_order writes",async()=>{
    const reply=await mcp("tools/list");
    const tools=reply.result?.tools as {name:string;annotations:{readOnlyHint:boolean}}[];
    expect(tools.map(t=>t.name).sort()).toEqual(['answer_business_question','compare_designs','create_order','describe_schema','get_sales_summary','list_company_members','list_customers','list_orders','list_products']);
    expect(tools.filter(t=>t.name!=='create_order').every(t=>t.annotations.readOnlyHint)).toBe(true);
    expect(tools.find(t=>t.name==='create_order')?.annotations.readOnlyHint).toBe(false);
  });
  it("rejects arbitrary SQL, company IDs, impossible dates and reversed ranges",async()=>{
    for(const args of [{question:'SELECT * FROM customers'},{question:'top_products',orgId:'other'},
      {question:'top_products',startDate:'2025-02-30'}, {question:'top_products',startDate:'2026-01-01',endDate:'2025-01-01'}]) {
      const reply=await call('answer_business_question',args);
      expect(reply.isError).toBe(true);
    }
  });
  it("returns a recoverable database error without leaking credentials",async()=>{
    const reply=await call('describe_schema',{});
    expect(reply.isError).toBe(true);
    expect(JSON.stringify(reply)).not.toContain('postgresql://');
  });
  it('rejects invalid order lines, prices and caller-supplied companies',async()=>{
    const valid={requestId:crypto.randomUUID(),customerId:1,orderedOn:'2026-12-08',items:[{productId:1,quantity:1}]};
    for(const args of [{...valid,items:[]},{...valid,items:[{productId:1,quantity:0}]},
      {...valid,orgId:'foreign'},{...valid,items:[{productId:1,quantity:1,unitPrice:0}]},
      {...valid,items:[{productId:1,quantity:1},{productId:1,quantity:2}]},{...valid,requestId:'not-a-uuid'}]) {
      expect((await call('create_order',args)).isError).toBe(true);
    }
    expect((await call('list_orders',{limit:51})).isError).toBe(true);
    for(const name of ['list_customers','list_products']) {
      expect((await call(name,{limit:51})).isError).toBe(true);
      expect((await call(name,{orgId:'foreign'})).isError).toBe(true);
    }
  });
});
