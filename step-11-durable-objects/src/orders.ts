import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Client } from "pg";
import { z } from "zod";
import type { Identity } from "./identity";
import { answer, reportOutput } from "./sales";

const id=z.number().int().min(1).max(2147483647);
export class OrderError extends Error {}
export const listInput=z.object({
  startDate:z.iso.date().default('2000-01-01').describe('Inclusive order date.'),
  endDate:z.iso.date().default('2100-01-01').describe('Exclusive order date.'),
  customerId:id.optional().describe('Filter to a customer ID returned in your orders.'),
  productId:id.optional().describe('Filter to orders containing this product ID.'),
  limit:z.number().int().min(1).max(50).default(20).describe('Orders per page, at most 50.'),
  cursor:z.string().max(2048).optional().describe('The nextCursor from this tool with the same filters.'),
}).strict();
type ListInput=z.infer<typeof listInput>;
const orderRow=z.object({ orderId:id, orderedOn:z.string(), customerId:id, customerName:z.string(), lineCount:z.number().int(), total:z.string() });
export const listOutput=z.object({ orders:z.array(orderRow),nextCursor:z.string().optional(),pageCount:z.number().int(),pageRevenue:z.string(),currency:z.literal('USD') });
const cursorPayload=z.object({date:z.iso.date(),id,expires:z.number().int()}).strict();

function filters(ctx:Identity,input:ListInput) {
  return JSON.stringify([ctx.orgId,ctx.userId,input.startDate,input.endDate,input.customerId??null,input.productId??null]);
}
function signature(body:string,bound:string,secret:string) {
  return createHmac('sha256',secret).update(bound+'\n'+body).digest();
}
function decodeCursor(input:ListInput,ctx:Identity,secret:string) {
  if(!input.cursor) return undefined;
  try {
    const [body,mac,...extra]=input.cursor.split('.');
    if(!body||!mac||extra.length) throw new Error();
    const expected=signature(body,filters(ctx,input),secret), actual=Buffer.from(mac,'base64url');
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected)) throw new Error();
    const parsed=cursorPayload.parse(JSON.parse(Buffer.from(body,'base64url').toString('utf8')));
    if(parsed.expires<Date.now()) throw new Error();
    return parsed;
  } catch { throw new OrderError('That cursor is invalid or expired. Call list_orders without a cursor to start again.'); }
}
export async function listOrders(client:Client,ctx:Identity,input:ListInput,secret:string) {
  if(input.startDate>=input.endDate) throw new OrderError('startDate must be before endDate.');
  const cursor=decodeCursor(input,ctx,secret);
  const query=await client.query(`SELECT o.order_id AS "orderId",o.ordered_on::text AS "orderedOn",
    c.customer_id AS "customerId",c.name AS "customerName",count(i.line_no)::integer AS "lineCount",
    sum(i.quantity*i.unit_price)::text AS total
    FROM orders o JOIN customers c ON (c.org_id,c.customer_id)=(o.org_id,o.customer_id)
    JOIN order_items i ON (i.org_id,i.order_id)=(o.org_id,o.order_id)
    WHERE o.org_id=$1 AND o.ordered_on >= $2::date AND o.ordered_on < $3::date
    AND ($4::integer IS NULL OR o.customer_id=$4)
    AND ($5::integer IS NULL OR EXISTS (SELECT 1 FROM order_items wanted
      WHERE wanted.org_id=$1 AND wanted.order_id=o.order_id AND wanted.product_id=$5))
    AND ($6::date IS NULL OR (o.ordered_on,o.order_id)<($6::date,$7::integer))
    GROUP BY o.org_id,o.order_id,c.customer_id,c.name
    ORDER BY o.ordered_on DESC,o.order_id DESC LIMIT $8`,
    [ctx.orgId,input.startDate,input.endDate,input.customerId??null,input.productId??null,cursor?.date??null,cursor?.id??null,input.limit+1]);
  const orders=z.array(orderRow).parse(query.rows.slice(0,input.limit));
  const last=orders.at(-1);
  let nextCursor:string|undefined;
  if(query.rows.length>input.limit&&last) {
    const body=Buffer.from(JSON.stringify({date:last.orderedOn,id:last.orderId,expires:Date.now()+3600000})).toString('base64url');
    nextCursor=body+'.'+signature(body,filters(ctx,input),secret).toString('base64url');
  }
  // Sum decimal cents as integers; avoid floating-point money calculations.
  const cents=orders.reduce((sum,o)=>sum+BigInt(o.total.replace('.','')),0n);
  return listOutput.parse({orders,...(nextCursor?{nextCursor}:{}),pageCount:orders.length,
    pageRevenue:`${cents/100n}.${(cents%100n).toString().padStart(2,'0')}`,currency:'USD'});
}

export const summaryInput=z.object({
  groupBy:z.enum(['month','product','customer']).describe('Summarize by calendar month, product or customer.'),
  startDate:z.iso.date().default('2000-01-01'),endDate:z.iso.date().default('2100-01-01'),
  limit:z.number().int().min(1).max(50).default(20),
}).strict();
export const summaryOutput=reportOutput;
export async function salesSummary(client:Client,ctx:Identity,input:z.infer<typeof summaryInput>) {
  if(input.startDate>=input.endDate) throw new OrderError('startDate must be before endDate.');
  const question={month:'monthly_revenue',product:'top_products',customer:'best_customers'} as const;
  return answer(client,ctx.orgId,{question:question[input.groupBy],startDate:input.startDate,endDate:input.endDate,limit:input.limit});
}

export const createInput=z.object({
  requestId:z.uuid().describe('A new UUID for this order. Retry with the same UUID and arguments to avoid duplicates.'),
  customerId:id.describe('An existing customer in your company.'),
  orderedOn:z.iso.date().describe('Date of this sale (YYYY-MM-DD).'),
  items:z.array(z.object({productId:id,quantity:z.number().int().min(1).max(10000)}).strict()).min(1).max(20)
    .refine(items=>new Set(items.map(i=>i.productId)).size===items.length,'Use one line per product.').describe('1 to 20 distinct products; price is copied from the catalog.'),
}).strict();
export const createOutput=z.object({orderId:id,requestId:z.uuid(),lineCount:z.number().int(),total:z.string(),currency:z.literal('USD'),replayed:z.boolean()});

export async function createOrder(client:Client,ctx:Identity,input:z.infer<typeof createInput>) {
  const hash=createHash('sha256').update(JSON.stringify([ctx.userId,input.customerId,input.orderedOn,
    [...input.items].sort((a,b)=>a.productId-b.productId)])).digest('hex');
  // One company's duplicate retry serializes, without locking other companies.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",[ctx.orgId,input.requestId]);
  const previous=await client.query(`SELECT o.order_id AS "orderId",o.request_hash AS hash,count(i.line_no)::integer AS "lineCount",sum(i.quantity*i.unit_price)::text AS total
    FROM orders o JOIN order_items i ON (i.org_id,i.order_id)=(o.org_id,o.order_id)
    WHERE o.org_id=$1 AND o.request_id=$2 GROUP BY o.org_id,o.order_id`,[ctx.orgId,input.requestId]);
  if(previous.rowCount) {
    if(previous.rows[0].hash!==hash) throw new OrderError('That requestId was used for different arguments. Use a new UUID for a new order.');
    return createOutput.parse({...previous.rows[0],requestId:input.requestId,currency:'USD',replayed:true});
  }
  // No FOR SHARE locks: they would need UPDATE privilege on the catalog, which
  // the connector no longer has (migration 006). The composite foreign keys on
  // orders and order_items still guarantee, at insert time, that the customer
  // and products exist in this company; the price read here is the sale price.
  const customer=await client.query("SELECT customer_id FROM customers WHERE org_id=$1 AND customer_id=$2",[ctx.orgId,input.customerId]);
  const products=await client.query<{product_id:number;catalog_price:string}>(
    "SELECT product_id,catalog_price FROM products WHERE org_id=$1 AND product_id=ANY($2::integer[]) ORDER BY product_id",
    [ctx.orgId,input.items.map(i=>i.productId)]);
  if(!customer.rowCount||products.rowCount!==input.items.length) throw new OrderError('Customer or product not found. Check IDs using your company data and retry.');
  const counter=await client.query(`INSERT INTO order_counters(org_id,last_id)
    SELECT $1,coalesce(max(order_id),0)+1 FROM orders WHERE org_id=$1
    ON CONFLICT(org_id) DO UPDATE SET last_id=order_counters.last_id+1 WHERE order_counters.org_id=$1 RETURNING last_id`,[ctx.orgId]);
  const orderId:number=counter.rows[0].last_id;
  await client.query("INSERT INTO orders(org_id,order_id,customer_id,ordered_on,request_id,request_hash) VALUES($1,$2,$3,$4,$5,$6)",
    [ctx.orgId,orderId,input.customerId,input.orderedOn,input.requestId,hash]);
  for(const [index,item] of input.items.entries()) {
    const product=products.rows.find(p=>p.product_id===item.productId);
    if(!product) throw new OrderError('Customer or product not found. Check IDs using your company data and retry.');
    await client.query("INSERT INTO order_items(org_id,order_id,line_no,product_id,quantity,unit_price) VALUES($1,$2,$3,$4,$5,$6)",
      [ctx.orgId,orderId,index+1,item.productId,item.quantity,product.catalog_price]);
  }
  const total=await client.query("SELECT sum(quantity*unit_price)::text AS total FROM order_items WHERE org_id=$1 AND order_id=$2",[ctx.orgId,orderId]);
  return createOutput.parse({orderId,requestId:input.requestId,lineCount:input.items.length,total:total.rows[0].total,currency:'USD',replayed:false});
}
