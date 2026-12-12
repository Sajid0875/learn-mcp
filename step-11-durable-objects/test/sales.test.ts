import { describe, expect, it } from "vitest";
import { call, mcp } from "./helpers";

describe("sales MCP contract",()=>{
  it("lists the sales, catalog, membership, tenant, search, widget, playbook and draft tools",async()=>{
    const reply=await mcp("tools/list");
    const tools=reply.result?.tools as {name:string;annotations:{readOnlyHint:boolean}}[];
    expect(tools.map(t=>t.name).sort()).toEqual(['add_policy_document','add_to_draft','answer_business_question','clear_draft','compare_designs','create_order','describe_schema','find_products','get_company_settings','get_sales_summary','invite_member','list_company_members','list_customers','list_my_companies','list_orders','list_products','remove_member','search_sales_policy','show_order_form','submit_draft','update_company_playbook','update_company_settings','view_draft']);
    expect(tools.filter(t=>!['create_order','update_company_settings','invite_member','remove_member','add_policy_document','update_company_playbook','add_to_draft','clear_draft','submit_draft'].includes(t.name)).every(t=>t.annotations.readOnlyHint)).toBe(true);
    expect(tools.find(t=>t.name==='create_order')?.annotations.readOnlyHint).toBe(false);
    expect(tools.find(t=>t.name==='update_company_settings')?.annotations.readOnlyHint).toBe(false);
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
