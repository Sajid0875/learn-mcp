import { pathToFileURL } from "node:url";
import type { Client } from "pg";
import { withDatabase } from "../src/database.ts";

// CLI-only: company IDs never enter an MCP tool. Existing company data is
// rejected so a demo seed cannot silently overwrite real records.
export async function seedCompany(client: Client, orgId: string) {
  if (!orgId || orgId.length>200 || orgId.startsWith("demo-")) throw new Error("Supply your own company ID from sign-in.");
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[orgId]);
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[orgId]);
    const existing = await client.query("SELECT 1 FROM customers WHERE org_id=$1 LIMIT 1",[orgId]);
    if (existing.rowCount) throw new Error("Company already has sales data; seed refused.");
    // Table and column names are fixed by the program, never CLI input.
    const copies = [
      ["staging.flat_sales","order_id,ordered_on,customer_id,customer_name,customer_email,customer_city,product_ids,product_names,category_names,catalog_prices,quantities,sale_prices"],
      ["customers","customer_id,name,email,city"], ["categories","category_id,name"],
      ["products","product_id,name,category_id,catalog_price,description"], ["orders","order_id,customer_id,ordered_on"],
      ["order_items","order_id,line_no,product_id,quantity,unit_price"],
    ];
    await client.query("SELECT set_config('app.tenant_id','demo-stockroom',true)");
    const snapshots=[];
    for (const [table,columns] of copies) {
      const data=await client.query(`SELECT ${columns} FROM ${table} WHERE org_id=$1`,['demo-stockroom']);
      if(!data.rowCount) throw new Error('Demo data is missing.');
      snapshots.push({table,columns,rows:data.rows});
    }
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[orgId]);
    for(const {table,columns,rows} of snapshots) {
      await client.query(`INSERT INTO ${table}(org_id,${columns}) SELECT $1,${columns}
        FROM jsonb_populate_recordset(NULL::${table},$2::jsonb)`,[orgId,JSON.stringify(rows)]);
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url=process.env.DATABASE_URL, orgId=process.argv[2];
  if (!url || !orgId) throw new Error("Usage: DATABASE_URL=<owner URL> npm run db:seed -- <your-company-id>");
  try { await withDatabase(url,c=>seedCompany(c,orgId)); console.log("Demo sales copied into your company."); }
  catch { console.error("Seed failed or company already has data; credentials and SQL data withheld."); process.exitCode=1; }
}
