import "dotenv/config";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {after,before,test} from "node:test";
import mysql,{type RowDataPacket} from "mysql2/promise";
import runtimePool from "../src/config/database";
import {
  configureDayBookOpenings,createDayBookPosting,getDayBookDailyReport,
  listDayBookEntries,
  type CreateDayBookPostingInput,
} from "../src/modules/transactions/canonical-daybook.service";
import {issueInvoice,InvoiceIssueError} from "../src/modules/invoices/invoice-issuance.service";
import {
  recordInvoiceCollection,getMonthlyInvoiceCollections
} from "../src/modules/invoices/invoice-cash-link.service";
import {createCashEntry,updateActiveCashEntry,listActiveCashEntries,
  CoreCashbookError} from "../src/modules/transactions/core-cashbook.service";

const disposable=process.env.CI==="true"&&
  process.env.GITHUB_ACTIONS==="true"&&process.env.RUNNER_OS==="Linux"&&
  process.env.GITHUB_REPOSITORY==="ibainfotech-lk/msme"&&
  process.env.NODE_ENV==="development"&&
  process.env.NOTETO_CI_DISPOSABLE_DB==="ONLY_THE_EPHEMERAL_MYSQL84_SERVICE"&&
  process.env.DB_HOST==="127.0.0.1"&&process.env.DB_PORT==="3307"&&
  process.env.DB_NAME==="noteto_dev"&&process.env.DB_USER==="noteto_services"&&
  process.env.DB_PASSWORD==="ci_dummy_unused_password";
if(!disposable)throw Error("STOP: F17.6c integration requires disposable GitHub CI MySQL");
process.env.NOTETO_F17_BOOKKEEPING_ENABLED="true";
process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED="true";
process.env.NOTETO_F17_INVOICING_ENABLED="true";
process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED="true";
const db=mysql.createPool({host:"127.0.0.1",port:3307,database:"noteto_dev",
  user:"noteto_services",password:"ci_dummy_unused_password",
  timezone:"Z",decimalNumbers:false,connectionLimit:8});
after(async()=>{await db.end();await runtimePool.end();});
const uid=()=>randomUUID();
interface Row extends RowDataPacket{
  n?:number;token?:string;entry_kind?:string;book_account?:string;
  transaction_type?:string;amount_lkr?:string;
  transfer_group_id?:string|null;voucher_reference?:string|null;
}
async function rows(sql:string,values:unknown[]=[]):Promise<Row[]>{
  const [r]=await db.execute<Row[]>(sql,values);return r;
}
before(async()=>{
  assert.equal((await rows("SELECT token FROM _noteto_ci_ephemeral_guard LIMIT 1"))[0]?.token,
    "ONLY_THE_EPHEMERAL_MYSQL84_SERVICE");
  assert.match(String((await rows("SELECT VERSION() AS token"))[0]?.token),/^8\.4\./);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL"
  ))[0]?.n),27);
  for(const permission of ["transactions.create","transactions.read","transactions.update",
    "invoices.create","invoices.read"]){
    await db.execute(
      "INSERT INTO permissions(id,\`key\`,description) VALUES(?,?,?) ON DUPLICATE KEY UPDATE \`key\`=\`key\`",
      [uid(),permission,"F17.6c disposable"]
    );
  }
});
interface Fixture{businessId:string;userId:string}
async function fixture(options:{
  held?:boolean;permissions?:string[];suspended?:boolean;
}={}):Promise<Fixture>{
  const businessId=uid(),userId=uid(),roleId=uid(),planId=uid(),subscriptionId=uid();
  const con=await db.getConnection();
  try{
    await con.beginTransaction();
    await con.execute(
      "INSERT INTO users(id,phone,status,updated_at) VALUES(?,?,'ACTIVE',UTC_TIMESTAMP(3))",
      [userId,"+9477"+String(Math.floor(Math.random()*10000000)).padStart(7,"0")]
    );
    await con.execute(
      "INSERT INTO businesses(id,name,registration_type,status,updated_at) VALUES(?,'DAYBOOK CI','SOLE_PROPRIETOR',?,UTC_TIMESTAMP(3))",
      [businessId,options.suspended?"SUSPENDED":"ACTIVE"]
    );
    await con.execute(
      "INSERT INTO roles(id,business_id,name,is_system_role,updated_at) VALUES(?,?,'OWNER',1,UTC_TIMESTAMP(3))",
      [roleId,businessId]
    );
    for(const key of options.permissions??["transactions.create","transactions.read","transactions.update"]){
      await con.execute(
        "INSERT INTO role_permissions(role_id,permission_id) SELECT ?,id FROM permissions WHERE \`key\`=?",
        [roleId,key]
      );
    }
    await con.execute(
      "INSERT INTO business_memberships(id,business_id,user_id,role_id,status,updated_at) VALUES(?,?,?,?,'ACTIVE',UTC_TIMESTAMP(3))",
      [uid(),businessId,userId,roleId]
    );
    await con.execute(
      "INSERT INTO subscription_plans(id,code,name,price_lkr,billing_interval,trial_days,invoice_limit,is_active,updated_at) VALUES(?,?,'DAYBOOK CI',499.00,'MONTHLY',0,30,1,UTC_TIMESTAMP(3))",
      [planId,"CI_DAYBOOK_"+uid().replace(/-/g,"").toUpperCase()]
    );
    await con.execute(
      "INSERT INTO business_subscriptions(id,business_id,plan_id,status,starts_at,current_period_end,trial_ends_at,held_at,updated_at) VALUES(?,?,?,'ACTIVE','2026-09-01 00:00:00.000','2027-12-31 23:59:59.000','2027-12-31 23:59:59.000',?,UTC_TIMESTAMP(3))",
      [subscriptionId,businessId,planId,options.held?"2026-11-01 00:00:00.000":null]
    );
    await con.execute(
      "UPDATE businesses SET current_subscription_id=? WHERE id=?",
      [subscriptionId,businessId]
    );
    await con.commit();
  }catch(e){await con.rollback();throw e;}finally{con.release();}
  return {businessId,userId};
}
async function opening(f:Fixture,cashLkr="15000.00",bankLkr="8000.00"){
  return configureDayBookOpenings({...f,openingOn:"2026-12-01",cashLkr,bankLkr});
}
function entry(f:Fixture,operation:CreateDayBookPostingInput["operation"],
 amountLkr:string,extra:Partial<CreateDayBookPostingInput>={}):CreateDayBookPostingInput{
 return {
   ...f,occurredOn:"2026-12-01",operation,amountLkr,
   description:"Synthetic cash or bank transaction",
   category:"UNCLASSIFIED",voucherReference:null,
   classification:operation.includes("_TO_")?"NON_PNL_PROVISIONAL":"UNREVIEWED",
   classificationReviewed:false,cashConfirmed:true,
   idempotencyKey:"f17_daybook_"+uid(),...extra
 };
}
function error(code:string){
  return (err:unknown):boolean=>{
    assert.ok(err instanceof CoreCashbookError);
    assert.equal(err.code,code);return true;
  };
}
test("both opening balances are atomic, explicit and idempotent",async()=>{
  const f=await fixture();
  const a=await opening(f),b=await opening(f);
  assert.equal(a.created,true);assert.equal(b.created,false);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_book_openings WHERE business_id=?",[f.businessId]
  ))[0]?.n),2);
  await assert.rejects(()=>opening(f,"15100.00","8000.00"),
    error("DAYBOOK_OPENING_CONFLICT"));
});
test("existing manual cashbook records prohibit overlapping new openings",async()=>{
  const f=await fixture();
  await createCashEntry({...f,occurredOn:"2026-11-20",amountLkr:"5.00",
    transactionType:"INCOME",category:"Sales",description:"Legacy cash",
    cashConfirmed:true,idempotencyKey:"legacy_"+uid()});
  await assert.rejects(()=>opening(f),error(
    "DAYBOOK_EXISTING_LEDGER_RECONCILIATION_REQUIRED"
  ));
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_book_openings WHERE business_id=?",[f.businessId]
  ))[0]?.n),0);
});
test("cash and bank movements persist in the one cash_transactions table",async()=>{
  const f=await fixture();await opening(f);
  const a=await createDayBookPosting(entry(f,"CASH_RECEIPT","3200.00",{
    voucherReference:"PR001",category:"SALES_INCOME",
    classification:"OPERATING_CANDIDATE",classificationReviewed:true
  }));
  assert.equal(a.created,true);assert.equal(a.transactionIds.length,1);
  const b=await createDayBookPosting(entry(f,"BANK_PAYMENT","500.00",{
    voucherReference:"PV001",category:"UTILITIES_EXPENSE",
    classification:"OPERATING_CANDIDATE",classificationReviewed:true,
  }));
  assert.equal(b.count,1);
  const tx=await rows(
    "SELECT book_account,entry_kind,transaction_type,voucher_reference FROM cash_transactions WHERE business_id=? ORDER BY voucher_reference",
    [f.businessId]
  );
  assert.equal(tx.length,2);
  assert.deepEqual(new Set(tx.map(x=>x.book_account)),new Set(["CASH","BANK"]));
  assert.deepEqual(new Set(tx.map(x=>x.voucher_reference)),new Set(["PR001","PV001"]));
  const saved=await listDayBookEntries({...f,from:"2026-12-01",through:"2026-12-01"});
  assert.equal(saved.items.length,2);
  assert.equal(saved.complete,true);
  assert.deepEqual(new Set(saved.items.map(i=>i.voucherReference)),new Set(["PR001","PV001"]));
  assert.deepEqual(new Set(saved.items.map(i=>i.account)),new Set(["CASH","BANK"]));
  assert.ok(saved.items.every(i=>i.description==="Synthetic cash or bank transaction"));
  const report=await getDayBookDailyReport({...f,from:"2026-12-01",through:"2026-12-01"});
  assert.equal(report.days[0]?.cashOpeningLkr,"15000.00");
  assert.equal(report.days[0]?.cashClosingLkr,"18200.00");
  assert.equal(report.days[0]?.bankClosingLkr,"7500.00");
  assert.equal(report.draftManagementNetLkr,"2700.00");
  assert.equal(report.incompleteEntryCount,0);
  assert.equal(report.isStatutoryProfitAndLoss,false);
});
test("two paired cash-bank transfer legs are atomic, neutral for operating net",async()=>{
  const f=await fixture();await opening(f);
  const input=entry(f,"CASH_TO_BANK","15000.00",{
    voucherReference:"PV100",category:"INTERNAL_TRANSFER"
  });
  const created=await createDayBookPosting(input);
  assert.equal(created.count,2);assert.ok(created.transferGroupId);
  const line=await rows(
    "SELECT book_account,entry_kind,transaction_type,amount_lkr,transfer_group_id FROM cash_transactions WHERE business_id=?",
    [f.businessId]
  );
  assert.equal(line.length,2);
  assert.deepEqual(new Set(line.map(x=>x.entry_kind)),new Set(["TRANSFER_IN","TRANSFER_OUT"]));
  assert.deepEqual(new Set(line.map(x=>x.book_account)),new Set(["CASH","BANK"]));
  assert.ok(line.every(x=>x.transfer_group_id===created.transferGroupId));
  const report=await getDayBookDailyReport({...f,from:"2026-12-01",through:"2026-12-01"});
  assert.equal(report.days[0]?.cashClosingLkr,"0.00");
  assert.equal(report.days[0]?.bankClosingLkr,"23000.00");
  assert.equal(report.days[0]?.transferLkr,"15000.00");
  assert.equal(report.draftManagementNetLkr,"0.00");
  assert.equal(report.incompleteEntryCount,0);
  const replay=await createDayBookPosting(input);
  assert.equal(replay.replayed,true);assert.equal(replay.count,2);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",
    [f.businessId]
  ))[0]?.n),2);
});
test("input replay changes cannot double-write and duplicate voucher is rejected",async()=>{
  const f=await fixture();await opening(f);
  const input=entry(f,"CASH_RECEIPT","900.00",{voucherReference:"PR55"});
  const first=await createDayBookPosting(input);
  const retry=await createDayBookPosting(input);
  assert.equal(first.created,true);assert.equal(retry.replayed,true);
  await assert.rejects(
    ()=>createDayBookPosting({...input,amountLkr:"901.00"}),
    error("DAYBOOK_IDEMPOTENCY_CONFLICT")
  );
  await assert.rejects(
    ()=>createDayBookPosting(entry(f,"CASH_RECEIPT","100.00",{
      voucherReference:"pr55"
    })),
    (err:unknown)=>Boolean(err)
  );
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",[f.businessId]
  ))[0]?.n),1);
});
test("accepted handwritten cash/bank calculation reproduces closing 9700 / 13000",async()=>{
  const f=await fixture();await opening(f);
  const items:[CreateDayBookPostingInput["operation"],string,string?][]=[
    ["CASH_TO_BANK","15000.00"],["BANK_TO_CASH","5000.00"],
    ["CASH_RECEIPT","3200.00","PR001"],
    ["CASH_PAYMENT","6000.00","PV001"],
    ["CASH_RECEIPT","5000.00","PR002"],
    ["BANK_PAYMENT","5000.00"],
    ["CASH_RECEIPT","8000.00","PR003"],
    ["CASH_PAYMENT","5500.00"],
    ["CASH_PAYMENT","5000.00","PV004"],
    ["CASH_RECEIPT","5000.00","PR004"]
  ];
  for(const [op,amountLkr,voucherReference] of items)
    await createDayBookPosting(entry(f,op,amountLkr,{
      voucherReference:voucherReference??null
    }));
  const r=await getDayBookDailyReport({...f,from:"2026-12-01",through:"2026-12-01"});
  assert.equal(r.days.length,1);
  assert.equal(r.days[0]?.cashOpeningLkr,"15000.00");
  assert.equal(r.days[0]?.cashReceivedLkr,"26200.00");
  assert.equal(r.days[0]?.cashPaidLkr,"31500.00");
  assert.equal(r.days[0]?.cashClosingLkr,"9700.00");
  assert.equal(r.days[0]?.bankOpeningLkr,"8000.00");
  assert.equal(r.days[0]?.bankReceivedLkr,"15000.00");
  assert.equal(r.days[0]?.bankPaidLkr,"10000.00");
  assert.equal(r.days[0]?.bankClosingLkr,"13000.00");
  assert.equal(r.draftManagementNetLkr,"0.00");
  assert.equal(r.incompleteEntryCount,8);
});
test("next-day report opening derives from persisted earlier transactions",async()=>{
  const f=await fixture();await opening(f);
  await createDayBookPosting(entry(f,"CASH_PAYMENT","100.00"));
  await createDayBookPosting(entry(f,"BANK_RECEIPT","500.00",{
    occurredOn:"2026-12-02",classification:"NON_PNL_PROVISIONAL",
    category:"LOAN_RECEIPT",classificationReviewed:true
  }));
  const report=await getDayBookDailyReport({...f,from:"2026-12-02",through:"2026-12-02"});
  assert.equal(report.days[0]?.cashOpeningLkr,"14900.00");
  assert.equal(report.days[0]?.cashClosingLkr,"14900.00");
  assert.equal(report.days[0]?.bankOpeningLkr,"8000.00");
  assert.equal(report.days[0]?.bankClosingLkr,"8500.00");
});
test("legacy editor and list cannot change or reclassify canonical entries",async()=>{
  const f=await fixture();await opening(f);
  const a=await createDayBookPosting(entry(f,"CASH_PAYMENT","100.00"));
  await assert.rejects(()=>updateActiveCashEntry({
    ...f,transactionId:a.transactionIds[0],expectedVersion:1,
    amountLkr:"110.00",category:"MISTAKEN",description:"Old endpoint",
    occurredOn:"2026-12-01",reason:"Do not edit canonical via legacy"
  }),error("DAYBOOK_DEDICATED_EDIT_REQUIRED"));
  const listed=await listActiveCashEntries({...f});
  assert.equal(listed.items.length,0);
  await assert.rejects(()=>createCashEntry({...f,occurredOn:"2026-12-01",
    amountLkr:"5.00",transactionType:"INCOME",category:"Old",description:"",
    cashConfirmed:true,idempotencyKey:"legacy_"+uid()}),
    error("LEGACY_CASH_CREATE_DISABLED_FOR_DAYBOOK"));
});
test("business isolation and missing permissions block reading or writing",async()=>{
  const a=await fixture(),b=await fixture();
  await opening(a);
  await assert.rejects(
    ()=>createDayBookPosting(entry(b,"CASH_RECEIPT","100.00")),
    error("DAYBOOK_OPENINGS_REQUIRED")
  );
  const c=await fixture({permissions:["transactions.read"]});
  await assert.rejects(()=>opening(c),error("CASHBOOK_PERMISSION_DENIED"));
  const x=await fixture({permissions:["transactions.create"]});
  await opening(x);
  await assert.rejects(
    ()=>getDayBookDailyReport({...x,from:"2026-12-01",through:"2026-12-01"}),
    error("CASHBOOK_PERMISSION_DENIED")
  );
});
test("reviewed category and direction must match or report stays unapproved",async()=>{
  const f=await fixture();await opening(f);
  await assert.rejects(
    ()=>createDayBookPosting(entry(f,"CASH_RECEIPT","100.00",{
      category:"UNCLASSIFIED",classification:"OPERATING_CANDIDATE",
      classificationReviewed:true
    })),
    error("DAYBOOK_OPERATING_CATEGORY_MISMATCH")
  );
  await assert.rejects(
    ()=>createDayBookPosting(entry(f,"BANK_RECEIPT","100.00",{
      category:"RENT_EXPENSE",classification:"OPERATING_CANDIDATE",
      classificationReviewed:true
    })),
    error("DAYBOOK_OPERATING_CATEGORY_MISMATCH")
  );
  await assert.rejects(
    ()=>createDayBookPosting(entry(f,"BANK_RECEIPT","100.00",{
      category:"GRANT_NEEDS_REVIEW",classification:"NON_PNL_PROVISIONAL",
      classificationReviewed:true
    })),
    error("DAYBOOK_NON_PNL_CATEGORY_REVIEW_REQUIRED")
  );
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",[f.businessId]
  ))[0]?.n),0);
});
test("held and suspended businesses may not write",async()=>{
  for(const f of [await fixture({held:true}),await fixture({suspended:true})]){
    await assert.rejects(()=>opening(f),(e:unknown)=>{
      assert.ok(e instanceof CoreCashbookError);
      assert.ok(["SUBSCRIPTION_NOT_WRITABLE","BUSINESS_NOT_ACTIVE"].includes(e.code));
      return true;
    });
  }
});

function colomboDay():string{
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Colombo",
    year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const at=(key:string)=>parts.find(p=>p.type===key)?.value??"";
  return at("year")+"-"+at("month")+"-"+at("day");
}
async function makeInvoice(f:Fixture){
  return issueInvoice({
    ...f,customerName:"Synthetic Bakery",
    customerEmail:null,notes:"CI fixture only",
    lines:[{description:"Test sale",quantity:"1.00",unitPriceLkr:"550.00"}],
    idempotencyKey:"invoice-ci-"+uid()
  });
}
test("30 issued invoices use quota but do not create 30 cashbook receipts",async()=>{
  const f=await fixture({permissions:[
    "transactions.create","transactions.read","invoices.create","invoices.read"
  ]});
  await opening(f);
  const invoices=[];
  for(let i=0;i<30;i++)invoices.push(await makeInvoice(f));
  assert.equal(invoices[27].quota.warningAt28,true);
  assert.equal(invoices[29].quota.remaining,0);
  await assert.rejects(()=>makeInvoice(f),(e:unknown)=>{
    assert.ok(e instanceof InvoiceIssueError);
    assert.equal(e.code,"INVOICE_MONTHLY_LIMIT_REACHED");
    return true;
  });
  const month=colomboDay().slice(0,7);
  const snapshot=await getMonthlyInvoiceCollections({...f,month});
  assert.equal(snapshot.used,30);
  assert.equal(snapshot.limit,30);
  assert.equal(snapshot.remainingSlots,0);
  assert.equal(snapshot.totalInvoicedLkr,"16500.00");
  assert.equal(snapshot.totalCollectedLkr,"0.00");
  assert.equal(snapshot.totalOutstandingLkr,"16500.00");
  assert.equal(snapshot.invoices.every(row=>row.collectionStatus==="UNPAID"),true);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",
    [f.businessId]))[0]?.n),0);
  const first=invoices[0];
  const firstCollection={
    ...f,invoiceId:first.id,occurredOn:colomboDay(),
    account:"CASH" as const,amountLkr:"200.00",
    voucherReference:"PR_INVOICE_001",
    cashConfirmed:true as const,idempotencyKey:"invoice-collection-ci-"+uid()
  };
  const a=await recordInvoiceCollection(firstCollection);
  assert.equal(a.created,true);
  assert.equal(a.paidLkr,"200.00");
  assert.equal(a.remainingLkr,"350.00");
  assert.equal(a.fullyPaid,false);
  const replay=await recordInvoiceCollection(firstCollection);
  assert.equal(replay.replayed,true);
  assert.equal(replay.cashTransactionId,a.cashTransactionId);
  await assert.rejects(
    ()=>recordInvoiceCollection({...firstCollection,amountLkr:"201.00"}),
    error("INVOICE_CASH_IDEMPOTENCY_CONFLICT"));
  await assert.rejects(()=>recordInvoiceCollection({
    ...firstCollection,amountLkr:"351.00",
    idempotencyKey:"invoice-collection-ci-"+uid()
  }),error("INVOICE_CASH_OVERPAYMENT"));
  const b=await recordInvoiceCollection({
    ...firstCollection,account:"BANK",amountLkr:"350.00",
    voucherReference:"PR_INVOICE_002",
    idempotencyKey:"invoice-collection-ci-"+uid()
  });
  assert.equal(b.paidLkr,"550.00");
  assert.equal(b.remainingLkr,"0.00");
  assert.equal(b.fullyPaid,true);
  const paidOverview=await getMonthlyInvoiceCollections({...f,month});
  assert.equal(paidOverview.used,30);
  assert.equal(paidOverview.remainingSlots,0);
  assert.equal(paidOverview.totalCollectedLkr,"550.00");
  assert.equal(paidOverview.totalOutstandingLkr,"15950.00");
  assert.equal(paidOverview.invoices.filter(row=>row.collectionStatus==="PAID").length,1);
  const cash=await getDayBookDailyReport({...f,from:colomboDay(),through:colomboDay()});
  assert.equal(cash.days[0].cashReceivedLkr,"200.00");
  assert.equal(cash.days[0].bankReceivedLkr,"350.00");
  assert.equal(cash.includedOperatingReceiptsLkr,"550.00");
  assert.equal(cash.draftManagementNetLkr,"550.00");
  const saved=await listDayBookEntries({...f,from:colomboDay(),through:colomboDay()});
  assert.equal(saved.items.length,2);
  assert.ok(saved.items.every(row=>row.invoiceId===first.id));
  assert.ok(saved.items.every(row=>row.invoiceNumber===first.invoiceNumber));
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM sales_invoice_cash_allocations WHERE business_id=?",
    [f.businessId]))[0]?.n),2);
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",
    [f.businessId]))[0]?.n),2);
});
test("cross-business invoice, permissions, pre-invoice receipt and closed feature fail safely",async()=>{
  const allowed=["transactions.create","transactions.read","invoices.create","invoices.read"];
  const f=await fixture({permissions:allowed}),other=await fixture({permissions:allowed});
  await opening(f);await opening(other);
  const invoice=await makeInvoice(f);
  const base={
    ...f,invoiceId:invoice.id,occurredOn:colomboDay(),account:"BANK" as const,
    amountLkr:"100.00",cashConfirmed:true as const,
    idempotencyKey:"invoice-ci-collection-"+uid(),voucherReference:null
  };
  await assert.rejects(()=>recordInvoiceCollection({...base,businessId:other.businessId,
    userId:other.userId}),error("INVOICE_CASH_INVOICE_NOT_FOUND"));
  const noInvoiceRead=await fixture({permissions:["transactions.create","transactions.read"]});
  await opening(noInvoiceRead);
  await assert.rejects(()=>getMonthlyInvoiceCollections({
    ...noInvoiceRead,month:colomboDay().slice(0,7)
  }),error("INVOICE_CASH_PERMISSION_DENIED"));
  // Exercise authorization with an otherwise valid collection payload.
  // A missing date/account/amount would be rejected earlier as BAD_REQUEST.
  await assert.rejects(()=>recordInvoiceCollection({
    ...base,businessId:noInvoiceRead.businessId,userId:noInvoiceRead.userId
  }),error("INVOICE_CASH_PERMISSION_DENIED"));
  const startDay="2026-12-01";
  if(colomboDay()>startDay){
    await assert.rejects(()=>recordInvoiceCollection({
      ...base,occurredOn:startDay
    }),error("INVOICE_CASH_BEFORE_ISSUE_DATE"));
  }
  const before=process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED;
  try{
    process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED="false";
    await assert.rejects(()=>recordInvoiceCollection(base),
      error("INVOICE_CASH_LINK_DISABLED"));
  }finally{process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED=before;}
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM sales_invoice_cash_allocations WHERE business_id=?",
    [f.businessId]))[0]?.n),0);
});
test("feature switch fails closed before writing and is independent of SMS",async()=>{
  const f=await fixture();
  const prev=process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED;
  try{
    process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED="false";
    await assert.rejects(()=>opening(f),error("DAYBOOK_PERSIST_DISABLED"));
    await assert.rejects(()=>createDayBookPosting(entry(f,"CASH_RECEIPT","100.00")),
      error("DAYBOOK_PERSIST_DISABLED"));
  }finally{process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED=prev;}
  assert.equal(Number((await rows(
    "SELECT COUNT(*) AS n FROM cash_book_openings WHERE business_id=?",[f.businessId]
  ))[0]?.n),0);
});
