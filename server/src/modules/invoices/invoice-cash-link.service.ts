import {enforceFreeBasicManualEntryQuota} from "../subscriptions/free-basic-quota.service";
import {createHash,randomUUID} from "node:crypto";
import type {RowDataPacket} from "mysql2/promise";
import {
  CoreCashbookError,authorizeCashbookOperation,inCashbookTransaction
} from "../transactions/core-cashbook.service";

/**
 * F.17.6f PRIVATE DEVELOPMENT ONLY. Invoice issuance remains cash-neutral.
 * A recorded (operator-confirmed, NOT gateway-verified) customer collection
 * creates exactly one canonical cash/bank receipt + one invoice allocation,
 * atomically. No subscription payments, tax or vendor payments are touched.
 */
type Account="CASH"|"BANK";
interface Actor{businessId:string;userId:string}
interface InvoiceRow extends RowDataPacket{
  id:string;invoice_number:string;issued_on:string;total_lkr:string;status:string;
}
interface ReceiptRow extends RowDataPacket{
  cash_transaction_id:string;request_sha256:string;
}
interface AllocationRow extends RowDataPacket{
  amount_lkr:string;cash_transaction_id:string;
}
interface OpeningRow extends RowDataPacket{
  account:Account;opening_on:string;
}
interface AccessRow extends RowDataPacket{allowed:number}
interface MonthRow extends RowDataPacket{
  id:string;invoice_number:string;issued_on:string;customer_name:string;
  total_lkr:string;paid_lkr:string;
}
interface QuotaRow extends RowDataPacket{invoice_limit:number}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/;
const KEY=/^[A-Za-z0-9:_-]{8,100}$/;
const REF=/^[A-Za-z0-9][A-Za-z0-9/_-]{0,39}$/;
function fail(code:string,status=400):never{
  throw new CoreCashbookError(code,status);
}
function gate():void{
  if(process.env.NODE_ENV!=="development"||
    process.env.NOTETO_F17_BOOKKEEPING_ENABLED!=="true"||
    process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED!=="true"||
    process.env.NOTETO_F17_INVOICING_ENABLED!=="true"||
    process.env.NOTETO_F17_INVOICE_COLLECTION_LINK_ENABLED!=="true")
    fail("INVOICE_CASH_LINK_DISABLED",503);
}
function validateActor(a:Actor):void{
  if(!a||!UUID.test(a.businessId)||!UUID.test(a.userId))
    fail("INVOICE_CASH_BAD_ACTOR");
}
function cents(v:string,allowZero=false):bigint{
  if(typeof v!=="string"||!MONEY.test(v))fail("INVOICE_CASH_BAD_AMOUNT");
  const [a,b]=v.split(".");
  const sum=BigInt(a)*100n+BigInt(b);
  if(!allowZero&&sum<=0n)fail("INVOICE_CASH_BAD_AMOUNT");
  return sum;
}
function fmt(n:bigint):string{
  return (n/100n).toString()+"."+(n%100n).toString().padStart(2,"0");
}
function todayColombo():string{
  const parts=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const at=(k:string)=>parts.find(p=>p.type===k)?.value??"";
  return at("year")+"-"+at("month")+"-"+at("day");
}
function validDay(v:string):boolean{
  if(typeof v!=="string"||!DATE.test(v)||v<"2000-01-01"||v>todayColombo())
    return false;
  const d=new Date(v+"T00:00:00.000Z");
  return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;
}
async function authorizeInvoiceRead(
  con:import("mysql2/promise").PoolConnection,a:Actor):Promise<void>{
  const [r]=await con.execute<AccessRow[]>(
    [
      "SELECT 1 AS allowed FROM business_memberships bm",
      "JOIN users u ON u.id=bm.user_id AND u.status='ACTIVE'",
      "JOIN roles ro ON ro.id=bm.role_id AND ro.business_id=bm.business_id",
      "JOIN role_permissions rp ON rp.role_id=ro.id",
      "JOIN permissions p ON p.id=rp.permission_id",
      "WHERE bm.business_id=? AND bm.user_id=? AND bm.status='ACTIVE'",
      "AND p.\`key\`='invoices.read' LIMIT 1"
    ].join(" "),[a.businessId,a.userId]
  );
  if(r.length!==1)fail("INVOICE_CASH_PERMISSION_DENIED",403);
}
export interface RecordInvoiceCollectionInput extends Actor{
  invoiceId:string;occurredOn:string;account:Account;amountLkr:string;
  voucherReference?:string|null;idempotencyKey:string;
  cashConfirmed:true;
}
export interface RecordInvoiceCollectionResult{
  created:boolean;replayed:boolean;invoiceId:string;
  cashTransactionId:string;invoiceNumber:string;account:Account;
  paidLkr:string;remainingLkr:string;fullyPaid:boolean;
  source:"OPERATOR_CONFIRMED";invoiceIssuedNoCash:true;
}
export async function recordInvoiceCollection(input:RecordInvoiceCollectionInput):
  Promise<RecordInvoiceCollectionResult>{
  gate();validateActor(input);
  if(!UUID.test(input.invoiceId)||!validDay(input.occurredOn)||
     !["CASH","BANK"].includes(input.account)||
     !KEY.test(input.idempotencyKey)||input.cashConfirmed!==true)
    fail("INVOICE_CASH_BAD_REQUEST");
  const amount=cents(input.amountLkr);
  const voucher=input.voucherReference==null||input.voucherReference.trim()===""?
    null:input.voucherReference.trim().toUpperCase();
  if(voucher!==null&&!REF.test(voucher))fail("INVOICE_CASH_BAD_REFERENCE");
  const hash=createHash("sha256").update(JSON.stringify({
    businessId:input.businessId,userId:input.userId,invoiceId:input.invoiceId,
    occurredOn:input.occurredOn,account:input.account,
    amountLkr:input.amountLkr,voucherReference:voucher,cashConfirmed:true
  })).digest("hex");
  return inCashbookTransaction(async(con,now)=>{
    await authorizeCashbookOperation(con,input,"transactions.create","CREATE_INCOME",now);
    await authorizeInvoiceRead(con,input);
    const [invoiceRows]=await con.execute<InvoiceRow[]>(
      [
        "SELECT id,invoice_number,DATE_FORMAT(issued_on,'%Y-%m-%d') AS issued_on,",
        "total_lkr,status FROM sales_invoices",
        "WHERE business_id=? AND id=? FOR UPDATE"
      ].join(" "),[input.businessId,input.invoiceId]
    );
    const invoice=invoiceRows[0];
    if(!invoice)fail("INVOICE_CASH_INVOICE_NOT_FOUND",404);
    if(invoice.status!=="ISSUED")fail("INVOICE_CASH_INVOICE_NOT_COLLECTABLE",409);
    if(input.occurredOn<invoice.issued_on)
      fail("INVOICE_CASH_BEFORE_ISSUE_DATE",409);
    const [prior]=await con.execute<ReceiptRow[]>(
      "SELECT cash_transaction_id,request_sha256 FROM cash_transaction_create_requests WHERE business_id=? AND idempotency_key=? FOR UPDATE",
      [input.businessId,input.idempotencyKey]
    );
    const [allocationRows]=await con.execute<AllocationRow[]>(
      "SELECT cash_transaction_id,amount_lkr FROM sales_invoice_cash_allocations WHERE business_id=? AND invoice_id=? ORDER BY created_at ASC,id ASC",
      [input.businessId,input.invoiceId]
    );
    const paid=allocationRows.reduce((n,row)=>n+cents(String(row.amount_lkr)),0n);
    const total=cents(String(invoice.total_lkr));
    if(paid>total)fail("INVOICE_CASH_CORRUPT_TOTAL",409);
    if(prior.length){
      if(prior[0].request_sha256!==hash)
        fail("INVOICE_CASH_IDEMPOTENCY_CONFLICT",409);
      const existing=allocationRows.find(row=>row.cash_transaction_id===prior[0].cash_transaction_id);
      if(!existing||cents(String(existing.amount_lkr))!==amount)
        fail("INVOICE_CASH_REPLAY_MISMATCH",409);
      return {
        created:false,replayed:true,invoiceId:invoice.id,
        cashTransactionId:prior[0].cash_transaction_id,
        invoiceNumber:invoice.invoice_number,account:input.account,
        paidLkr:fmt(paid),remainingLkr:fmt(total-paid),fullyPaid:paid===total,
        source:"OPERATOR_CONFIRMED" as const,invoiceIssuedNoCash:true as const
      };
    }
    if(amount>total-paid)fail("INVOICE_CASH_OVERPAYMENT",409);
    const [openings]=await con.execute<OpeningRow[]>(
      "SELECT account,DATE_FORMAT(opening_on,'%Y-%m-%d') AS opening_on FROM cash_book_openings WHERE business_id=? FOR UPDATE",
      [input.businessId]
    );
    if(openings.length!==2||
       !openings.some(x=>x.account==="CASH")||
       !openings.some(x=>x.account==="BANK")||
       openings[0].opening_on!==openings[1].opening_on)
      fail("DAYBOOK_OPENINGS_REQUIRED",409);
    if(input.occurredOn<openings[0].opening_on)
      fail("INVOICE_CASH_BEFORE_OPENING_DATE",409);
    // Collection receipts are canonical income entries and share the same
    // Free Basic daily allowance as manual cash/bank receipts.
    await enforceFreeBasicManualEntryQuota(con,{
      businessId:input.businessId,transactionType:"INCOME",
      occurredOn:input.occurredOn,
    });
    const id=randomUUID();
    await con.execute(
      [
        "INSERT INTO cash_transactions",
        "(id,business_id,created_by_user_id,transaction_type,",
        "book_account,entry_kind,voucher_reference,transfer_group_id,",
        "classification_reviewed,amount_lkr,category,description,occurred_on,",
        "created_at,updated_at,version)",
        "VALUES (?,?,?,'INCOME',?,'OPERATING_CANDIDATE',?,NULL,",
        "1,?,'SALES_INCOME',?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),1)"
      ].join(" "),[
        id,input.businessId,input.userId,input.account,voucher,
        input.amountLkr,"Invoice "+invoice.invoice_number+" - customer collection",
        input.occurredOn
      ]
    );
    await con.execute(
      [
        "INSERT INTO sales_invoice_cash_allocations",
        "(id,business_id,invoice_id,cash_transaction_id,amount_lkr,created_by_user_id,created_at)",
        "VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))"
      ].join(" "),[
        randomUUID(),input.businessId,input.invoiceId,id,
        input.amountLkr,input.userId
      ]
    );
    await con.execute(
      [
        "INSERT INTO cash_transaction_create_requests",
        "(id,business_id,cash_transaction_id,created_by_user_id,",
        "idempotency_key,request_sha256,created_at)",
        "VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))"
      ].join(" "),[
        randomUUID(),input.businessId,id,input.userId,
        input.idempotencyKey,hash
      ]
    );
    const next=paid+amount;
    return {
      created:true,replayed:false,invoiceId:invoice.id,cashTransactionId:id,
      invoiceNumber:invoice.invoice_number,account:input.account,
      paidLkr:fmt(next),remainingLkr:fmt(total-next),fullyPaid:next===total,
      source:"OPERATOR_CONFIRMED" as const,invoiceIssuedNoCash:true as const
    };
  });
}
export interface MonthInvoiceCashSummary{
  invoiceId:string;invoiceNumber:string;issuedOn:string;customerName:string;
  totalLkr:string;paidLkr:string;remainingLkr:string;
  collectionStatus:"UNPAID"|"PARTIALLY_PAID"|"PAID";
}
export interface MonthInvoiceCashOverview{
  month:string;limit:number;used:number;remainingSlots:number;
  warningAt28:boolean;
  totalInvoicedLkr:string;totalCollectedLkr:string;totalOutstandingLkr:string;
  invoices:MonthInvoiceCashSummary[];
  cashPostingFromIssuance:false;source:"CANONICAL_LEDGER_ALLOCATIONS";
}
export async function getMonthlyInvoiceCollections(input:Actor&{month:string}):
  Promise<MonthInvoiceCashOverview>{
  gate();validateActor(input);
  if(typeof input.month!=="string"||!MONTH.test(input.month)||
     input.month<"2000-01"||input.month>todayColombo().slice(0,7))
    fail("INVOICE_CASH_BAD_MONTH");
  return inCashbookTransaction(async(con,now)=>{
    await authorizeCashbookOperation(con,input,"transactions.read","VIEW_PREVIOUS_ENTRIES",now);
    await authorizeInvoiceRead(con,input);
    const [plans]=await con.execute<QuotaRow[]>(
      [
        "SELECT sp.invoice_limit FROM businesses b",
        "JOIN business_subscriptions bs ON bs.id=b.current_subscription_id AND bs.business_id=b.id",
        "JOIN subscription_plans sp ON sp.id=bs.plan_id WHERE b.id=?"
      ].join(" "),[input.businessId]
    );
    const limit=Number(plans[0]?.invoice_limit);
    if(!Number.isSafeInteger(limit)||limit<1||limit>30)
      fail("INVOICE_CASH_BAD_QUOTA",409);
    const [rows]=await con.execute<MonthRow[]>(
      [
        "SELECT si.id,si.invoice_number,",
        "DATE_FORMAT(si.issued_on,'%Y-%m-%d') AS issued_on,",
        "si.customer_name,si.total_lkr,",
        "COALESCE(SUM(a.amount_lkr),0.00) AS paid_lkr",
        "FROM sales_invoices si LEFT JOIN sales_invoice_cash_allocations a",
        "ON a.business_id=si.business_id AND a.invoice_id=si.id",
        "WHERE si.business_id=? AND si.billing_month=?",
        "GROUP BY si.id,si.invoice_number,si.invoice_sequence,si.issued_on,si.customer_name,si.total_lkr",
        "ORDER BY si.invoice_sequence ASC,si.id ASC LIMIT 31"
      ].join(" "),[input.businessId,input.month+"-01"]
    );
    if(rows.length>30)fail("INVOICE_CASH_QUOTA_CORRUPT",409);
    let invoiced=0n,received=0n;
    const invoices=rows.map(row=>{
      const total=cents(String(row.total_lkr));
      const paid=cents(String(row.paid_lkr),true);
      if(paid>total)fail("INVOICE_CASH_CORRUPT_TOTAL",409);
      invoiced+=total;received+=paid;
      return {
        invoiceId:row.id,invoiceNumber:row.invoice_number,
        issuedOn:row.issued_on,customerName:row.customer_name,
        totalLkr:fmt(total),paidLkr:fmt(paid),remainingLkr:fmt(total-paid),
        collectionStatus:paid===0n?"UNPAID" as const:
          paid===total?"PAID" as const:"PARTIALLY_PAID" as const
      };
    });
    return {
      month:input.month,limit,used:rows.length,
      remainingSlots:Math.max(0,limit-rows.length),
      warningAt28:rows.length>=28,
      totalInvoicedLkr:fmt(invoiced),totalCollectedLkr:fmt(received),
      totalOutstandingLkr:fmt(invoiced-received),
      invoices,cashPostingFromIssuance:false,
      source:"CANONICAL_LEDGER_ALLOCATIONS" as const
    };
  });
}
