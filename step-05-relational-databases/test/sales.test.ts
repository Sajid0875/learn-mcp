import { describe, expect, it } from "vitest";
import { call, mcp } from "./helpers";

describe("sales MCP contract",()=>{
  it("lists only the sales and membership tools, all read-only",async()=>{
    const reply=await mcp("tools/list");
    const tools=reply.result?.tools as {name:string;annotations:{readOnlyHint:boolean}}[];
    expect(tools.map(t=>t.name).sort()).toEqual(['answer_business_question','compare_designs','describe_schema','list_company_members']);
    expect(tools.every(t=>t.annotations.readOnlyHint)).toBe(true);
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
});
