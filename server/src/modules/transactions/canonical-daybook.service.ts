import {enforceFreeBasicManualEntryQuota} from "../subscriptions/free-basic-quota.service";
import {createHash,randomUUID} from "node:crypto";
import type {RowDataPacket} from "mysql2/promise";
import {
  CoreCashbookError,
  authorizeCashbookOperation,
  inCashbookTransaction,
} from "./core-cashbook.service";

/**
 * F.17.6c — isolated, private-development writes to the EXISTING canonical
 * cash_transactions ledger. No bank API, payroll voucher, tax calculation,
 * invoice settlement or production route is enabled.
 *
 * First both explicit account openings must be registered for a business
 * with ZERO prior cash_transactions. We never guess historical balances.
 */
type Account="CASH"|"BANK";
type Operation="CASH_RECEIPT"|"CASH_PAYMENT"|"BANK_RECEIPT"|"BANK_PAYMENT"|
  "CASH_TO_BANK"|"BANK_TO_CASH";
type Classification="UNREVIEWED"|"OPERATING_CANDIDATE"|"NON_PNL_PROVISIONAL";
type Kind=Classification|"TRANSFER_IN"|"TRANSFER_OUT";
type Direction="INCOME"|"EXPENSE";
interface Ref{businessId:string;userId:string}
interface OpeningRow extends RowDataPacket{
  account:Account;opening_on:string;amount_lkr:string;
}
interface ReceiptRow extends RowDataPacket{
  cash_transaction_id:string;request_sha256:string;
}
interface CanonicalRow extends RowDataPacket{
  id:string;occurred_on:string;book_account:Account;
  transaction_type:Direction;entry_kind:Kind;
  classification_reviewed:number;amount_lkr:string;
  voucher_reference:string|null;transfer_group_id:string|null;
  category:string;description:string;
  invoice_id?:string|null;linked_invoice_number?:string|null;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONEY=/^(?:0|[1-9][0-9]{0,9})\.\d{2}$/;
const DAY=/^\d{4}-\d{2}-\d{2}$/;
const KEY=/^[a-zA-Z0-9:_-]{8,100}$/;
const REF=/^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,39}$/;
const maxRows=2000;
const operatingReceipts=new Set([
  "SALES_INCOME","SERVICE_INCOME","OTHER_OPERATING_INCOME"
]);
const operatingPayments=new Set([
  "WAGES_EXPENSE","RENT_EXPENSE","UTILITIES_EXPENSE",
  "OPERATING_SUPPLIES_EXPENSE","OTHER_OPERATING_EXPENSE"
]);
const reviewedNonPnlReceipts=new Set([
  "OWNER_CAPITAL","LOAN_RECEIPT","STAFF_ADVANCE_RECOVERY"
]);
const reviewedNonPnlPayments=new Set([
  "OWNER_DRAWING","LOAN_PRINCIPAL_REPAYMENT",
  "ASSET_PURCHASE","STAFF_ADVANCE_PAYMENT"
]);
function reject(code:string,status=400):never{
  throw new CoreCashbookError(code,status);
}
function gate():void{
  if(process.env.NODE_ENV!=="development"||
    process.env.NOTETO_F17_BOOKKEEPING_ENABLED!=="true"||
    process.env.NOTETO_F17_DAYBOOK_PERSIST_ENABLED!=="true"){
    reject("DAYBOOK_PERSIST_DISABLED",503);
  }
}
function checkIdentity(input:Ref):void{
  if(!input||!UUID.test(input.businessId)||!UUID.test(input.userId))
    reject("DAYBOOK_INVALID_IDENTITY");
}
function moneyCents(value:string,allowZero=false):bigint{
  if(typeof value!=="string"||!MONEY.test(value))reject("DAYBOOK_BAD_AMOUNT");
  const [major,minor]=value.split(".");
  const amount=BigInt(major)*100n+BigInt(minor);
  if(!allowZero&&amount===0n)reject("DAYBOOK_BAD_AMOUNT");
  return amount;
}
function money(cents:bigint):string{
  const abs=cents<0n?-cents:cents;
  return (cents<0n?"-":"")+(abs/100n).toString()+"."+
    (abs%100n).toString().padStart(2,"0");
}
function todayColombo():string{
  const p=new Intl.DateTimeFormat("en-US",{
    timeZone:"Asia/Colombo",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date());
  const v=(k:string)=>p.find(x=>x.type===k)?.value??"";
  return v("year")+"-"+v("month")+"-"+v("day");
}
function validateDay(date:string):void{
  if(typeof date!=="string"||!DAY.test(date)||
     date<"2000-01-01"||date>todayColombo())reject("DAYBOOK_BAD_DATE");
  const dt=new Date(date+"T00:00:00.000Z");
  if(!Number.isFinite(dt.getTime())||dt.toISOString().slice(0,10)!==date)
    reject("DAYBOOK_BAD_DATE");
}
function checkOpenings(rows:OpeningRow[]):{date:string;cash:bigint;bank:bigint}{
  const cash=rows.find(row=>row.account==="CASH");
  const bank=rows.find(row=>row.account==="BANK");
  if(rows.length!==2||!cash||!bank||cash.opening_on!==bank.opening_on)
    reject("DAYBOOK_OPENINGS_REQUIRED",409);
  return {
    date:cash.opening_on,
    cash:moneyCents(String(cash.amount_lkr),true),
    bank:moneyCents(String(bank.amount_lkr),true),
  };
}
export interface ConfigureDayBookOpeningInput extends Ref{
  openingOn:string;cashLkr:string;bankLkr:string;
}
export async function configureDayBookOpenings(input:ConfigureDayBookOpeningInput):
  Promise<{created:boolean;openingOn:string;cashLkr:string;bankLkr:string}> {
  gate();checkIdentity(input);validateDay(input.openingOn);
  const cash=moneyCents(input.cashLkr,true);
  const bank=moneyCents(input.bankLkr,true);
  return inCashbookTransaction(async(con,at)=>{
    await authorizeCashbookOperation(con,input,"transactions.create","CREATE_INCOME",at);
    const [existing]=await con.execute<OpeningRow[]>(
      "SELECT account,DATE_FORMAT(opening_on,'%Y-%m-%d') AS opening_on,amount_lkr FROM cash_book_openings WHERE business_id=? FOR UPDATE",
      [input.businessId]
    );
    if(existing.length!==0){
      const current=checkOpenings(existing);
      if(current.date!==input.openingOn||current.cash!==cash||current.bank!==bank)
        reject("DAYBOOK_OPENING_CONFLICT",409);
      return {created:false,openingOn:current.date,cashLkr:money(cash),bankLkr:money(bank)};
    }
    // Never place a fresh opening on top of existing legacy or canonical rows.
    const [prior]=await con.execute<(RowDataPacket&{n:number})[]>(
      "SELECT COUNT(*) AS n FROM cash_transactions WHERE business_id=?",
      [input.businessId]
    );
    if(Number(prior[0]?.n)!==0)reject("DAYBOOK_EXISTING_LEDGER_RECONCILIATION_REQUIRED",409);
    await con.execute(
      "INSERT INTO cash_book_openings (business_id,account,opening_on,amount_lkr,created_by_user_id) VALUES (?,?,?,?,?),(?,?,?,?,?)",
      [input.businessId,"CASH",input.openingOn,input.cashLkr,input.userId,
       input.businessId,"BANK",input.openingOn,input.bankLkr,input.userId]
    );
    return {created:true,openingOn:input.openingOn,cashLkr:money(cash),bankLkr:money(bank)};
  });
}
export interface CreateDayBookPostingInput extends Ref{
  occurredOn:string;operation:Operation;amountLkr:string;
  description:string;category:string;
  voucherReference?:string|null;
  classification:Classification;
  classificationReviewed:boolean;
  cashConfirmed:true;
  idempotencyKey:string;
}
export interface CreateDayBookPostingResult{
  created:boolean;replayed:boolean;
  transactionIds:string[];transferGroupId:string|null;
  count:number;
  reportGenerated:false;invoiceCreated:false;subscriptionActivated:false;
}
function leg(operation:Operation):Array<{account:Account;direction:Direction;kind:Kind}>{
  switch(operation){
    case "CASH_RECEIPT":return [{account:"CASH",direction:"INCOME",kind:"UNREVIEWED"}];
    case "CASH_PAYMENT":return [{account:"CASH",direction:"EXPENSE",kind:"UNREVIEWED"}];
    case "BANK_RECEIPT":return [{account:"BANK",direction:"INCOME",kind:"UNREVIEWED"}];
    case "BANK_PAYMENT":return [{account:"BANK",direction:"EXPENSE",kind:"UNREVIEWED"}];
    case "CASH_TO_BANK":return [
      {account:"CASH",direction:"EXPENSE",kind:"TRANSFER_OUT"},
      {account:"BANK",direction:"INCOME",kind:"TRANSFER_IN"},
    ];
    case "BANK_TO_CASH":return [
      {account:"BANK",direction:"EXPENSE",kind:"TRANSFER_OUT"},
      {account:"CASH",direction:"INCOME",kind:"TRANSFER_IN"},
    ];
    default:return reject("DAYBOOK_BAD_OPERATION");
  }
}
export async function createDayBookPosting(input:CreateDayBookPostingInput):
  Promise<CreateDayBookPostingResult>{
  gate();checkIdentity(input);validateDay(input.occurredOn);
  moneyCents(input.amountLkr);
  if(!KEY.test(input.idempotencyKey)||input.cashConfirmed!==true||
     typeof input.description!=="string"||input.description.length>500||
     typeof input.category!=="string"||
     input.category.trim().length<1||input.category.trim().length>100||
     !["UNREVIEWED","OPERATING_CANDIDATE","NON_PNL_PROVISIONAL"].includes(input.classification)||
     typeof input.classificationReviewed!=="boolean"){
    reject("DAYBOOK_BAD_POSTING");
  }
  const legs=leg(input.operation);
  const transferring=legs.length===2;
  if(transferring&&
      (input.classification!=="NON_PNL_PROVISIONAL"||
       input.classificationReviewed)){
    reject("DAYBOOK_TRANSFER_NEVER_PROFIT");
  }
  if(input.classification==="UNREVIEWED"&&input.classificationReviewed)
    reject("DAYBOOK_UNREVIEWED_CANNOT_BE_APPROVED");
  if(!transferring&&input.classificationReviewed){
    const receipt=legs[0].direction==="INCOME";
    if(input.classification==="OPERATING_CANDIDATE"){
      if(!(receipt?operatingReceipts:operatingPayments).has(input.category))
        reject("DAYBOOK_OPERATING_CATEGORY_MISMATCH");
    }else if(input.classification==="NON_PNL_PROVISIONAL"){
      if(!(receipt?reviewedNonPnlReceipts:reviewedNonPnlPayments).has(input.category))
        reject("DAYBOOK_NON_PNL_CATEGORY_REVIEW_REQUIRED");
    }
  }
  const voucher=input.voucherReference==null||input.voucherReference.trim()===""
    ?null:input.voucherReference.trim().toUpperCase();
  if(voucher!==null&&!REF.test(voucher))reject("DAYBOOK_BAD_REFERENCE");
  const category=transferring?"INTERNAL_TRANSFER":input.category.trim();
  const hash=createHash("sha256").update(JSON.stringify({
    businessId:input.businessId,userId:input.userId,
    occurredOn:input.occurredOn,operation:input.operation,amountLkr:input.amountLkr,
    description:input.description,category,voucher,
    classification:input.classification,
    classificationReviewed:input.classificationReviewed,
    cashConfirmed:true
  })).digest("hex");
  return inCashbookTransaction(async(con,at)=>{
    await authorizeCashbookOperation(con,input,"transactions.create",
      legs[0].direction==="INCOME"?"CREATE_INCOME":"CREATE_EXPENSE",at);
    // A paired transfer has both inflow and outflow; require BOTH capabilities.
    if(transferring){
      await authorizeCashbookOperation(con,input,"transactions.create",
        "CREATE_INCOME",at);
      await authorizeCashbookOperation(con,input,"transactions.create",
        "CREATE_EXPENSE",at);
    }
    const [old]=await con.execute<ReceiptRow[]>(
      "SELECT cash_transaction_id,request_sha256 FROM cash_transaction_create_requests WHERE business_id=? AND idempotency_key=? FOR UPDATE",
      [input.businessId,input.idempotencyKey]
    );
    if(old.length){
      if(old[0].request_sha256!==hash)reject("DAYBOOK_IDEMPOTENCY_CONFLICT",409);
      const [primary]=await con.execute<CanonicalRow[]>(
        "SELECT id,transfer_group_id FROM cash_transactions WHERE business_id=? AND id=?",
        [input.businessId,old[0].cash_transaction_id]
      );
      if(primary.length!==1)reject("DAYBOOK_REPLAY_INTEGRITY_ERROR",409);
      let ids=[primary[0].id];
      const group=primary[0].transfer_group_id;
      if(transferring){
        if(!group)reject("DAYBOOK_REPLAY_INTEGRITY_ERROR",409);
        const [pair]=await con.execute<CanonicalRow[]>(
          "SELECT id FROM cash_transactions WHERE business_id=? AND transfer_group_id=? ORDER BY id ASC",
          [input.businessId,group]
        );
        if(pair.length!==2||!pair.some(row=>row.id===primary[0].id))
          reject("DAYBOOK_REPLAY_INTEGRITY_ERROR",409);
        ids=pair.map(row=>row.id);
      }else if(group)reject("DAYBOOK_REPLAY_INTEGRITY_ERROR",409);
      return {
        created:false,replayed:true,transactionIds:ids,
        transferGroupId:group??null,count:ids.length,
        reportGenerated:false,invoiceCreated:false,subscriptionActivated:false,
      };
    }
    const [openings]=await con.execute<OpeningRow[]>(
      "SELECT account,DATE_FORMAT(opening_on,'%Y-%m-%d') AS opening_on,amount_lkr FROM cash_book_openings WHERE business_id=? FOR UPDATE",
      [input.businessId]
    );
    const opening=checkOpenings(openings);
    if(input.occurredOn<opening.date)reject("DAYBOOK_ENTRY_BEFORE_OPENING",409);
    if(!transferring){
      await enforceFreeBasicManualEntryQuota(con,{
        businessId:input.businessId,transactionType:legs[0].direction,
        occurredOn:input.occurredOn,
      });
    }
    const group=transferring?randomUUID():null;
    const ids:string[]=[];
    for(let n=0;n<legs.length;n++){
      const item=legs[n];
      const id=randomUUID();ids.push(id);
      await con.execute(
        [
          "INSERT INTO cash_transactions",
          "(id,business_id,created_by_user_id,transaction_type,",
          "book_account,entry_kind,voucher_reference,transfer_group_id,",
          "classification_reviewed,amount_lkr,category,description,occurred_on,",
          "created_at,updated_at,version)",
          "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),1)",
        ].join(" "),
        [id,input.businessId,input.userId,item.direction,item.account,
         transferring?item.kind:input.classification,
         n===0?voucher:null,group,
         !transferring&&input.classificationReviewed?1:0,
         input.amountLkr,category,input.description,input.occurredOn]
      );
    }
    await con.execute(
      [
        "INSERT INTO cash_transaction_create_requests",
        "(id,business_id,cash_transaction_id,created_by_user_id,",
        "idempotency_key,request_sha256,created_at)",
        "VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))",
      ].join(" "),[randomUUID(),input.businessId,ids[0],input.userId,
      input.idempotencyKey,hash]
    );
    return {
      created:true,replayed:false,transactionIds:ids,
      transferGroupId:group,count:ids.length,
      reportGenerated:false,invoiceCreated:false,subscriptionActivated:false,
    };
  });
}
export interface DayBookDayResult{
  date:string;cashOpeningLkr:string;cashReceivedLkr:string;
  cashPaidLkr:string;cashClosingLkr:string;
  bankOpeningLkr:string;bankReceivedLkr:string;
  bankPaidLkr:string;bankClosingLkr:string;
  transferLkr:string;unreviewedCount:number;
}
export interface DayBookReportResult{
  openingDate:string;
  days:DayBookDayResult[];
  includedOperatingReceiptsLkr:string;
  includedOperatingPaymentsLkr:string;
  draftManagementNetLkr:string;
  incompleteEntryCount:number;
  isStatutoryProfitAndLoss:false;
  isBankReconciled:false;taxCalculated:false;
  persistedTransactions:true;
}
export async function getDayBookDailyReport(input:Ref&{
  from:string;through:string;
}):Promise<DayBookReportResult>{
  gate();checkIdentity(input);validateDay(input.from);validateDay(input.through);
  if(input.from>input.through)reject("DAYBOOK_BAD_RANGE");
  return inCashbookTransaction(async(con,at)=>{
    await authorizeCashbookOperation(con,input,"transactions.read","VIEW_PREVIOUS_ENTRIES",at);
    const [openings]=await con.execute<OpeningRow[]>(
      "SELECT account,DATE_FORMAT(opening_on,'%Y-%m-%d') AS opening_on,amount_lkr FROM cash_book_openings WHERE business_id=?",
      [input.businessId]
    );
    const opening=checkOpenings(openings);
    if(input.from<opening.date)reject("DAYBOOK_REPORT_BEFORE_OPENING",409);
    const [items]=await con.execute<CanonicalRow[]>(
      [
        "SELECT id,DATE_FORMAT(occurred_on,'%Y-%m-%d') AS occurred_on,",
        "book_account,transaction_type,entry_kind,classification_reviewed,",
        "amount_lkr,voucher_reference,transfer_group_id,category,description",
        "FROM cash_transactions WHERE business_id=?",
        "AND entry_kind<>'LEGACY_UNREVIEWED'",
        "AND occurred_on>=? AND occurred_on<=?",
        "ORDER BY occurred_on ASC,created_at ASC,id ASC LIMIT ?",
      ].join(" "),[input.businessId,opening.date,input.through,maxRows+1]
    );
    if(items.length>maxRows)reject("DAYBOOK_REPORT_LIMIT_EXCEEDED",409);
    const groups=new Map<string,CanonicalRow[]>();
    for(const line of items){
      if(line.entry_kind==="TRANSFER_IN"||line.entry_kind==="TRANSFER_OUT"){
        if(!line.transfer_group_id)reject("DAYBOOK_BROKEN_TRANSFER",409);
        const rows=groups.get(line.transfer_group_id)??[];
        rows.push(line);groups.set(line.transfer_group_id,rows);
      }else if(line.transfer_group_id)reject("DAYBOOK_BROKEN_TRANSFER",409);
    }
    for(const rows of groups.values()){
      if(rows.length!==2||
         rows[0].entry_kind===rows[1].entry_kind||
         rows[0].book_account===rows[1].book_account||
         rows[0].occurred_on!==rows[1].occurred_on||
         moneyCents(String(rows[0].amount_lkr))!==moneyCents(String(rows[1].amount_lkr)))
        reject("DAYBOOK_BROKEN_TRANSFER",409);
    }
    let cash=opening.cash,bank=opening.bank;
    let opIncome=0n,opExpense=0n,incomplete=0;
    const reports:DayBookDayResult[]=[];
    const flush=(date:string|null,sub?:ReturnType<typeof newTotals>,
      cashOpening?:bigint,bankOpening?:bigint)=>{
      if(!date||!sub||cashOpening===undefined||bankOpening===undefined)return;
      if(date<input.from)return;
      reports.push({
        date,cashOpeningLkr:money(cashOpening),cashReceivedLkr:money(sub.cr),
        cashPaidLkr:money(sub.cp),cashClosingLkr:money(cash),
        bankOpeningLkr:money(bankOpening),bankReceivedLkr:money(sub.br),
        bankPaidLkr:money(sub.bp),bankClosingLkr:money(bank),
        transferLkr:money(sub.transfer),unreviewedCount:sub.unreviewed
      });
    };
    function newTotals(){
      return {cr:0n,cp:0n,br:0n,bp:0n,transfer:0n,
        unreviewed:0,opIn:0n,opOut:0n};
    }
    let date:string|null=null;
    let dayStartCash=cash,dayStartBank=bank,sub=newTotals();
    for(const line of items){
      if(date!==line.occurred_on){
        flush(date,sub,dayStartCash,dayStartBank);
        date=line.occurred_on;dayStartCash=cash;dayStartBank=bank;
        sub=newTotals();
      }
      const value=moneyCents(String(line.amount_lkr));
      if(line.book_account==="CASH"){
        if(line.transaction_type==="INCOME"){sub.cr+=value;cash+=value;}
        else{sub.cp+=value;cash-=value;}
      }else if(line.book_account==="BANK"){
        if(line.transaction_type==="INCOME"){sub.br+=value;bank+=value;}
        else{sub.bp+=value;bank-=value;}
      }else reject("DAYBOOK_BAD_STORED_ACCOUNT",409);
      if(line.entry_kind==="TRANSFER_OUT")sub.transfer+=value;
      if(line.occurred_on>=input.from){
        if(line.entry_kind==="OPERATING_CANDIDATE"&&
           line.classification_reviewed===1){
          if(line.transaction_type==="INCOME"){opIncome+=value;sub.opIn+=value;}
          else{opExpense+=value;sub.opOut+=value;}
        }else if(!["TRANSFER_OUT","TRANSFER_IN"].includes(line.entry_kind)&&
          (line.entry_kind==="UNREVIEWED"||line.classification_reviewed!==1)){
          incomplete++;sub.unreviewed++;
        }
      }
    }
    flush(date,sub,dayStartCash,dayStartBank);
    // No stored daily snapshot: recalculate deterministically from canonical rows.
    // Show a no-entry target date, carrying forward any prior closing.
    if(reports.length===0){
      reports.push({
        date:input.through,cashOpeningLkr:money(cash),cashReceivedLkr:"0.00",
        cashPaidLkr:"0.00",cashClosingLkr:money(cash),
        bankOpeningLkr:money(bank),bankReceivedLkr:"0.00",
        bankPaidLkr:"0.00",bankClosingLkr:money(bank),
        transferLkr:"0.00",unreviewedCount:0,
      });
    }
    return {
      openingDate:opening.date,days:reports,
      includedOperatingReceiptsLkr:money(opIncome),
      includedOperatingPaymentsLkr:money(opExpense),
      draftManagementNetLkr:money(opIncome-opExpense),
      incompleteEntryCount:incomplete,
      isStatutoryProfitAndLoss:false,isBankReconciled:false,
      taxCalculated:false,persistedTransactions:true,
    };
  });
}


export interface StoredDayBookEntry{
  id:string;
  occurredOn:string;
  account:Account;
  direction:Direction;
  kind:Kind;
  amountLkr:string;
  voucherReference:string|null;
  transferGroupId:string|null;
  category:string;
  description:string;
  classificationReviewed:boolean;
  invoiceId:string|null;invoiceNumber:string|null;
}
export async function listDayBookEntries(input:Ref&{from:string;through:string}):
  Promise<{items:StoredDayBookEntry[];mode:"FULL";complete:true}>{
  gate();checkIdentity(input);validateDay(input.from);validateDay(input.through);
  if(input.from>input.through)reject("DAYBOOK_BAD_RANGE");
  return inCashbookTransaction(async(con,at)=>{
    await authorizeCashbookOperation(con,input,"transactions.read","VIEW_PREVIOUS_ENTRIES",at);
    const [openings]=await con.execute<OpeningRow[]>(
      "SELECT account,DATE_FORMAT(opening_on,'%Y-%m-%d') AS opening_on,amount_lkr FROM cash_book_openings WHERE business_id=?",
      [input.businessId]
    );
    const opening=checkOpenings(openings);
    if(input.from<opening.date)reject("DAYBOOK_REPORT_BEFORE_OPENING",409);
    const [items]=await con.execute<CanonicalRow[]>(
      [
        "SELECT ct.id,DATE_FORMAT(ct.occurred_on,'%Y-%m-%d') AS occurred_on,",
        "ct.book_account,ct.transaction_type,ct.entry_kind,ct.classification_reviewed,",
        "ct.amount_lkr,ct.voucher_reference,ct.transfer_group_id,ct.category,ct.description,",
        "a.invoice_id,si.invoice_number AS linked_invoice_number",
        "FROM cash_transactions ct",
        "LEFT JOIN sales_invoice_cash_allocations a",
        "ON a.business_id=ct.business_id AND a.cash_transaction_id=ct.id",
        "LEFT JOIN sales_invoices si ON si.business_id=a.business_id AND si.id=a.invoice_id",
        "WHERE ct.business_id=? AND ct.entry_kind<>'LEGACY_UNREVIEWED'",
        "AND ct.occurred_on>=? AND ct.occurred_on<=?",
        "ORDER BY ct.occurred_on ASC,ct.created_at ASC,ct.id ASC LIMIT ?"
      ].join(" "),[input.businessId,input.from,input.through,maxRows+1]
    );
    if(items.length>maxRows)reject("DAYBOOK_REPORT_LIMIT_EXCEEDED",409);
    return {
      items:items.map(row=>({
        id:row.id,occurredOn:row.occurred_on,account:row.book_account,
        direction:row.transaction_type,kind:row.entry_kind,
        amountLkr:money(moneyCents(String(row.amount_lkr))),
        voucherReference:row.voucher_reference,
        transferGroupId:row.transfer_group_id,
        category:row.category,description:row.description,
        classificationReviewed:row.classification_reviewed===1,
        invoiceId:row.invoice_id??null,invoiceNumber:row.linked_invoice_number??null,
      })),
      mode:"FULL" as const,complete:true as const
    };
  });
}
