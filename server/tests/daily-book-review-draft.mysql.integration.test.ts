import "dotenv/config";
import assert from "node:assert/strict";
import {randomUUID,randomInt} from "node:crypto";
import {before,after,test} from "node:test";
import mysql,{type RowDataPacket,type PoolConnection} from "mysql2/promise";
import runtimePool from "../src/config/database";
import {
  createDailyBookReviewDraft,getLatestDailyBookReviewDraft,
  updateDailyBookReviewDraft,DailyBookDraftError,
  validateDraftContent
} from "../src/modules/transactions/daily-book-review-draft.service";
import {CoreCashbookError} from "../src/modules/transactions/core-cashbook.service";

const safe=process.env.CI==="true"&&
  process.env.GITHUB_ACTIONS==="true"&&
  process.env.RUNNER_OS==="Linux"&&
  process.env.GITHUB_REPOSITORY==="ibainfotech-lk/msme"&&
  process.env.NODE_ENV==="development"&&
  process.env.NOTETO_CI_DISPOSABLE_DB==="ONLY_THE_EPHEMERAL_MYSQL84_SERVICE"&&
  process.env.DB_HOST==="127.0.0.1"&&
  process.env.DB_PORT==="3307"&&
  process.env.DB_NAME==="noteto_dev"&&
  process.env.DB_USER==="noteto_services"&&
  process.env.DB_PASSWORD==="ci_dummy_unused_password";
if(!safe)throw Error("STOP: daily book drafts require disposable GitHub Actions MySQL only");
process.env.NOTETO_F17_BOOKKEEPING_ENABLED="true";
process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED="true";
const db=mysql.createPool({host:"127.0.0.1",port:3307,database:"noteto_dev",
  user:"noteto_services",password:"ci_dummy_unused_password",
  timezone:"Z",connectionLimit:8});
after(async()=>{await db.end();await runtimePool.end();});
const uuid=()=>randomUUID();
interface Row extends RowDataPacket{
  n?:number;token?:string;status?:string;version?:number;id?:string;
  reason?:string;prior_version?:number;new_version?:number;
}
async function rows(sql:string,args:unknown[]=[]):Promise<Row[]>{
  const [result]=await db.execute<Row[]>(sql,args);return result;
}
before(async()=>{
  assert.equal((await rows(
    "SELECT token FROM _noteto_ci_ephemeral_guard LIMIT 1"
  ))[0]?.token,"ONLY_THE_EPHEMERAL_MYSQL84_SERVICE");
  assert.match(String((await rows("SELECT VERSION() AS token"))[0]?.token),/^8\.4\./);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL"
  ))[0]?.n),26);
  for(const permission of ["transactions.create","transactions.read","transactions.update"]){
    await db.execute(
      "INSERT INTO permissions(id,\`key\`,description) VALUES (?,?,?) ON DUPLICATE KEY UPDATE \`key\`=\`key\`",
      [uuid(),permission,"F17.6c disposable CI"]
    );
  }
});
interface Fixture{businessId:string;userId:string}
async function fixture(options:{
  held?:boolean;permissions?:string[];status?:"ACTIVE"|"SUSPENDED"
}={}):Promise<Fixture>{
  const businessId=uuid(),userId=uuid(),roleId=uuid(),planId=uuid(),subscriptionId=uuid();
  const con=await db.getConnection();
  try{
    await con.beginTransaction();
    await con.execute(
      "INSERT INTO users(id,phone,status,updated_at) VALUES (?,?,'ACTIVE',UTC_TIMESTAMP(3))",
      [userId,"+9477"+String(randomInt(0,10_000_000)).padStart(7,"0")]
    );
    await con.execute(
      "INSERT INTO businesses(id,name,registration_type,status,updated_at) VALUES (?,'Daily Draft CI','SOLE_PROPRIETOR',?,UTC_TIMESTAMP(3))",
      [businessId,options.status??"ACTIVE"]
    );
    await con.execute(
      "INSERT INTO roles(id,business_id,name,is_system_role,updated_at) VALUES (?,?,'OWNER',1,UTC_TIMESTAMP(3))",
      [roleId,businessId]
    );
    for(const permission of options.permissions??[
      "transactions.create","transactions.read","transactions.update"
    ]){
      await con.execute(
        "INSERT INTO role_permissions(role_id,permission_id) SELECT ?,id FROM permissions WHERE \`key\`=?",
        [roleId,permission]
      );
    }
    await con.execute(
      "INSERT INTO business_memberships(id,business_id,user_id,role_id,status,updated_at) "+
      "VALUES (?,?,?,?,'ACTIVE',UTC_TIMESTAMP(3))",
      [uuid(),businessId,userId,roleId]
    );
    await con.execute(
      "INSERT INTO subscription_plans "+
      "(id,code,name,price_lkr,billing_interval,trial_days,invoice_limit,is_active,updated_at) "+
      "VALUES (?,?,'DRAFT TEST',499.00,'MONTHLY',0,30,1,UTC_TIMESTAMP(3))",
      [planId,"F17D_"+uuid().replace(/-/g,"").toUpperCase()]
    );
    await con.execute(
      "INSERT INTO business_subscriptions "+
      "(id,business_id,plan_id,status,starts_at,current_period_end,trial_ends_at,held_at,updated_at) "+
      "VALUES (?,?,?,'ACTIVE','2026-09-01 00:00:00.000',"+
      "'2027-12-31 23:59:59.000',NULL,?,UTC_TIMESTAMP(3))",
      [subscriptionId,businessId,planId,
       options.held?"2026-11-01 00:00:00.000":null]
    );
    await con.execute(
      "UPDATE businesses SET current_subscription_id=? WHERE id=?",
      [subscriptionId,businessId]
    );
    await con.commit();
    return {businessId,userId};
  }catch(e){await con.rollback();throw e;}
  finally{con.release();}
}
function doc(changes:Record<string,unknown>={}){
  return {
    sourceLabel:"Scan reviewed manually",
    openingCashLkr:"15000.00",
    openingBankLkr:"8000.00",
    lines:[{
      id:uuid(),occurredOn:"2026-12-01",details:"Unverified source item",
      voucherRef:"PR001",operation:"CASH_RECEIPT",amountLkr:"3200.00",
      treatment:"REVIEW_REQUIRED"
    }],
    reviewNotes:"PR005 grant and PV005 voucher unreadable: do not post",
    ...changes
  };
}
function item(f:Fixture,content:unknown=doc()){
  return {businessId:f.businessId,userId:f.userId,
    idempotencyKey:"review_"+uuid(),content};
}
function expected(code:string){
  return (e:unknown)=>{
    assert.ok(e instanceof CoreCashbookError||e instanceof DailyBookDraftError);
    assert.equal(e.code,code);return true;
  };
}
test("creates a DRAFT record and reloads all unverified values; no ledger write",async()=>{
  const f=await fixture(),input=item(f);
  const result=await createDailyBookReviewDraft(input);
  assert.equal(result.status,"DRAFT");
  assert.equal(result.officialLedgerPosted,false);
  assert.equal(result.approvedProfitAndLoss,false);
  assert.equal(result.version,1);
  assert.equal(result.openingCashLkr,"15000.00");
  assert.equal(result.reviewNotes.includes("PV005"),true);
  const latest=await getLatestDailyBookReviewDraft(f);
  assert.equal(latest?.draftId,result.draftId);
  assert.deepEqual(latest?.lines,result.lines);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",
    [f.businessId]
  ))[0]?.n),0);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM sales_invoices WHERE business_id=?",
    [f.businessId]
  ))[0]?.n),0);
});
test("exact idempotent POST replay returns the original draft",async()=>{
  const f=await fixture(),input=item(f);
  const one=await createDailyBookReviewDraft(input);
  const two=await createDailyBookReviewDraft(input);
  assert.equal(two.draftId,one.draftId);
  assert.equal(two.replayed,true);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM daily_book_review_drafts WHERE business_id=?",
    [f.businessId]
  ))[0]?.n),1);
  await assert.rejects(
    ()=>createDailyBookReviewDraft({...input,content:doc()}),
    expected("DAILY_BOOK_DRAFT_KEY_CONFLICT")
  );
});
test("audited correction increases version and records prior/new evidence",async()=>{
  const f=await fixture();
  const initial=await createDailyBookReviewDraft(item(f));
  const changed=await updateDailyBookReviewDraft({
    ...f,draftId:initial.draftId,expectedVersion:1,
    reason:"Reviewed voucher description",
    content:{
      sourceLabel:"Reviewed copy",
      openingCashLkr:initial.openingCashLkr,
      openingBankLkr:initial.openingBankLkr,
      lines:initial.lines,
      reviewNotes:"PV005 amount still requires original voucher"
    }
  });
  assert.equal(changed.version,2);
  assert.equal(changed.status,"DRAFT");
  assert.equal(changed.approvedProfitAndLoss,false);
  const audit=await rows(
    "SELECT prior_version,new_version,reason FROM daily_book_review_audits WHERE draft_id=?",
    [initial.draftId]
  );
  assert.equal(audit.length,1);
  assert.equal(audit[0]?.prior_version,1);
  assert.equal(audit[0]?.new_version,2);
  await assert.rejects(
    ()=>updateDailyBookReviewDraft({
      ...f,draftId:initial.draftId,expectedVersion:1,
      reason:"Stale edit blocked",content:doc()
    }),
    expected("DAILY_BOOK_VERSION_CONFLICT")
  );
});
test("invalid rows, duplicate references and operating transfers fail before DB",async()=>{
  const f=await fixture();
  const original=doc() as ReturnType<typeof doc>&{lines:Array<Record<string,unknown>>};
  const duplicate=doc({
    lines:[original.lines[0],{...original.lines[0],id:uuid(),voucherRef:"pr001"}]
  });
  assert.throws(()=>validateDraftContent(duplicate),expected("DUPLICATE_DAILY_BOOK_VOUCHER"));
  const wrongTransfer=doc({
    lines:[{...original.lines[0],operation:"CASH_TO_BANK",
      treatment:"OPERATING_CANDIDATE"}]
  });
  assert.throws(()=>validateDraftContent(wrongTransfer),
    expected("DAILY_BOOK_TRANSFER_NOT_OPERATING"));
  const amount=doc({lines:[{...original.lines[0],amountLkr:"0.00"}]});
  await assert.rejects(
    ()=>createDailyBookReviewDraft(item(f,amount)),
    expected("INVALID_DAILY_BOOK_ROW")
  );
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM daily_book_review_drafts WHERE business_id=?",
    [f.businessId]
  ))[0]?.n),0);
});
test("no cross-tenant reads or edits, even with a known draft ID",async()=>{
  const a=await fixture(),b=await fixture();
  const draft=await createDailyBookReviewDraft(item(a));
  const bLatest=await getLatestDailyBookReviewDraft(b);
  assert.equal(bLatest,null);
  await assert.rejects(
    ()=>updateDailyBookReviewDraft({
      ...b,draftId:draft.draftId,expectedVersion:1,
      reason:"Cross tenant denied",content:doc()
    }),expected("DAILY_BOOK_DRAFT_NOT_FOUND")
  );
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM daily_book_review_audits WHERE draft_id=?",
    [draft.draftId]
  ))[0]?.n),0);
});
test("restricted role and held subscription cannot save drafts",async()=>{
  const a=await fixture({permissions:["transactions.read"]});
  await assert.rejects(()=>createDailyBookReviewDraft(item(a)),
    expected("CASHBOOK_PERMISSION_DENIED"));
  const b=await fixture({held:true});
  await assert.rejects(()=>createDailyBookReviewDraft(item(b)),
    expected("SUBSCRIPTION_NOT_WRITABLE"));
});
test("production or disabled flag blocks before database access",async()=>{
  const f=await fixture(),input=item(f);
  let calls=0;
  const forbidden=async():Promise<never>=>{
    calls++;throw Error("UNEXPECTED_DB_CONNECT");
  };
  const node=process.env.NODE_ENV,flag=process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED;
  try{
    process.env.NODE_ENV="production";
    await assert.rejects(()=>createDailyBookReviewDraft(input,forbidden),
      expected("DAILY_BOOK_DRAFTS_DISABLED"));
    process.env.NODE_ENV=node;
    process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED="false";
    await assert.rejects(()=>createDailyBookReviewDraft(input,forbidden),
      expected("DAILY_BOOK_DRAFTS_DISABLED"));
  }finally{
    process.env.NODE_ENV=node;
    process.env.NOTETO_F17_DAILY_BOOK_DRAFTS_ENABLED=flag;
  }
  assert.equal(calls,0);
});
