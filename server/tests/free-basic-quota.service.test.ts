import assert from "node:assert/strict";
import {test} from "node:test";
import type {PoolConnection} from "mysql2/promise";
import {enforceFreeBasicManualEntryQuota,FreeBasicQuotaError} from "../src/modules/subscriptions/free-basic-quota.service";
type Query={sql:string;args:unknown[]};
function connection(code:string,used:number|string){
 const queries:Query[]=[];
 const fake={execute:async(sql:string,args:unknown[])=>{
  queries.push({sql,args});
  if(sql.includes("SELECT sp.code"))return [[{code}],[]];
  if(sql.includes("COUNT(*) AS used"))return [[{used}],[]];
  throw new Error("UNEXPECTED_QUERY");
 }} as unknown as PoolConnection;
 return {fake,queries};
}
const input={businessId:"tenant-a",transactionType:"INCOME" as const,occurredOn:"2027-01-01"};
test("fifth income record allowed, sixth refused at source with tenant/date/type filter",async()=>{
 const ok=connection("NOTETO_FREE_BASIC",4);
 await enforceFreeBasicManualEntryQuota(ok.fake,input);
 const q=ok.queries.at(-1)!;
 assert.deepEqual(q.args,["tenant-a","2027-01-01","INCOME"]);
 assert.match(q.sql,/entry_kind NOT IN/);
 const full=connection("NOTETO_FREE_BASIC",5);
 await assert.rejects(enforceFreeBasicManualEntryQuota(full.fake,input),
  (e:unknown)=>e instanceof FreeBasicQuotaError&&e.code==="DAILY_INCOME_LIMIT");
});
test("expense has independent five-per-day slot",async()=>{
 await enforceFreeBasicManualEntryQuota(connection("NOTETO_FREE_BASIC",4).fake,
  {...input,transactionType:"EXPENSE"});
 await assert.rejects(enforceFreeBasicManualEntryQuota(
   connection("NOTETO_FREE_BASIC",5).fake,{...input,transactionType:"EXPENSE"}),
   (e:unknown)=>e instanceof FreeBasicQuotaError&&e.code==="DAILY_EXPENSE_LIMIT");
});
test("paid plan stays unaffected by Free Basic limits",async()=>{
 const paid=connection("NOTETO_MONTHLY",999);
 await enforceFreeBasicManualEntryQuota(paid.fake,input);
 assert.equal(paid.queries.length,1);
});
test("missing subscription and invalid usage count fail closed",async()=>{
 await assert.rejects(enforceFreeBasicManualEntryQuota(connection("NOTETO_FREE_BASIC",-1).fake,input),
  (e:unknown)=>e instanceof FreeBasicQuotaError&&e.code==="INVALID_USAGE_CONTEXT");
 const fake={execute:async()=>[[],[]]} as unknown as PoolConnection;
 await assert.rejects(enforceFreeBasicManualEntryQuota(fake,input),
  (e:unknown)=>e instanceof FreeBasicQuotaError&&e.code==="FREE_QUOTA_SUBSCRIPTION_MISSING");
});
test("bad date never reaches SQL",async()=>{
 const c=connection("NOTETO_FREE_BASIC",0);
 await assert.rejects(enforceFreeBasicManualEntryQuota(c.fake,{...input,occurredOn:"2027-02-30"}),
  (e:unknown)=>e instanceof FreeBasicQuotaError&&e.code==="INVALID_FREE_QUOTA_CONTEXT");
 assert.equal(c.queries.length,0);
});
