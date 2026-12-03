/**
 * F.17.6b — CASH-BASIS MANAGEMENT REPORT PREVIEW (not a statutory P&L).
 *
 * All calculations use the same in-memory, unposted cash/bank daybook lines.
 * No duplicate receipt posting, no bank reconciliation, no tax computation,
 * no invented profit from transfers, loans, grants, equipment or advances.
 * Only individually reviewed, explicitly classified OPERATING candidates
 * are included. Any unresolved operating receipt/payment marks the report
 * incomplete and the displayed net as a PARTIAL CANDIDATE, not final profit.
 */
import {
  calculateDayBook,
  DayBookPreviewError,
  type DayBookInputLine,
  type DayBookOperation,
  type DayBookTreatment,
} from "./daily-book";
export type ReportPeriod="DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY";
export type AccountingCode =
  | "UNCLASSIFIED"
  | "SALES_INCOME" | "SERVICE_INCOME" | "OTHER_OPERATING_INCOME"
  | "WAGES_EXPENSE" | "RENT_EXPENSE" | "UTILITIES_EXPENSE"
  | "OPERATING_SUPPLIES_EXPENSE" | "OTHER_OPERATING_EXPENSE"
  | "OWNER_CAPITAL" | "OWNER_DRAWING" | "LOAN_RECEIPT"
  | "LOAN_PRINCIPAL_REPAYMENT" | "ASSET_PURCHASE"
  | "GRANT_NEEDS_REVIEW" | "STAFF_ADVANCE_PAYMENT"
  | "STAFF_ADVANCE_RECOVERY" | "TRANSFER";
export interface ClassifiedDayBookLine extends DayBookInputLine {
  reportCode?:AccountingCode;
  /** Operator confirmed a cash-basis management category; NOT an audit sign-off. */
  classificationConfirmed?:boolean;
}
export interface CashBasisCategoryTotal {
  code:AccountingCode;
  label:string;
  amountLkr:string;
  entryCount:number;
}
export interface CashBasisPeriodBreakdown {
  period:string;
  externalInLkr:string;externalOutLkr:string;
  includedOperatingInLkr:string;includedOperatingOutLkr:string;
  transferLkr:string;needsReviewEntries:number;
}
export interface CashBasisReport {
  period:ReportPeriod;
  periodKey:string;
  periodStart:string;
  periodEnd:string;
  cashReceivedLkr:string;
  cashPaidLkr:string;
  bankReceivedLkr:string;
  bankPaidLkr:string;
  externalReceiptsLkr:string;
  externalPaymentsLkr:string;
  transfersLkr:string;
  operatingIncomeIncludedLkr:string;
  operatingExpenseIncludedLkr:string;
  managementNetCandidateLkr:string;
  nonPnlMovementsLkr:string;
  unresolvedMovementsLkr:string;
  unresolvedEntryCount:number;
  unknownAmountSourceCount:number;
  categoryTotals:CashBasisCategoryTotal[];
  breakdown:CashBasisPeriodBreakdown[];
  isCompleteForManagementCashBasis:boolean;
  /** This is always a DRAFT and never a statutory or accrual report. */
  status:"REVIEW_REQUIRED"|"MANAGEMENT_CASH_BASIS_DRAFT";
  reportBasis:"CASH_BASIS_MANAGEMENT_PREVIEW";
  isStatutoryProfitAndLoss:false;
  isTaxCalculation:false;
  isBankReconciled:false;
  persisted:false;
}
const receiptOps=new Set<DayBookOperation>(["CASH_RECEIPT","BANK_RECEIPT"]);
const paymentOps=new Set<DayBookOperation>(["CASH_PAYMENT","BANK_PAYMENT"]);
const transferOps=new Set<DayBookOperation>(["CASH_TO_BANK","BANK_TO_CASH"]);
const revenues=new Set<AccountingCode>([
  "SALES_INCOME","SERVICE_INCOME","OTHER_OPERATING_INCOME",
]);
const expenses=new Set<AccountingCode>([
  "WAGES_EXPENSE","RENT_EXPENSE","UTILITIES_EXPENSE",
  "OPERATING_SUPPLIES_EXPENSE","OTHER_OPERATING_EXPENSE",
]);
const neutralReceipt=new Set<AccountingCode>([
  "OWNER_CAPITAL","LOAN_RECEIPT","GRANT_NEEDS_REVIEW",
  "STAFF_ADVANCE_RECOVERY",
]);
const neutralPayment=new Set<AccountingCode>([
  "OWNER_DRAWING","LOAN_PRINCIPAL_REPAYMENT","ASSET_PURCHASE",
  "STAFF_ADVANCE_PAYMENT",
]);
export const accountingCodes:readonly AccountingCode[]=[
  "UNCLASSIFIED","SALES_INCOME","SERVICE_INCOME",
  "OTHER_OPERATING_INCOME","WAGES_EXPENSE","RENT_EXPENSE",
  "UTILITIES_EXPENSE","OPERATING_SUPPLIES_EXPENSE",
  "OTHER_OPERATING_EXPENSE","OWNER_CAPITAL","OWNER_DRAWING",
  "LOAN_RECEIPT","LOAN_PRINCIPAL_REPAYMENT","ASSET_PURCHASE",
  "GRANT_NEEDS_REVIEW","STAFF_ADVANCE_PAYMENT",
  "STAFF_ADVANCE_RECOVERY","TRANSFER",
];
export function recommendedTreatment(
  code:AccountingCode
):DayBookTreatment{
  if(revenues.has(code)||expenses.has(code))
    return "OPERATING_CANDIDATE";
  if(code==="UNCLASSIFIED"||code==="GRANT_NEEDS_REVIEW")
    return "REVIEW_REQUIRED";
  return "NON_PNL_PROVISIONAL";
}
export function accountingDirection(code:AccountingCode):
  "RECEIPT"|"PAYMENT"|"TRANSFER"|"EITHER"{
  if(revenues.has(code)||neutralReceipt.has(code))return "RECEIPT";
  if(expenses.has(code)||neutralPayment.has(code))return "PAYMENT";
  if(code==="TRANSFER")return "TRANSFER";
  return "EITHER";
}
export function isOperatingCode(code:AccountingCode):boolean{
  return revenues.has(code)||expenses.has(code);
}
export function isValidAccountingCode(code:unknown):code is AccountingCode{
  return typeof code==="string"&&accountingCodes.includes(code as AccountingCode);
}
function fail():never{throw new DayBookPreviewError("DAYBOOK_REPORT_REVIEW_REQUIRED");}
function cents(value:string):bigint{
  if(!/^-?(?:0|[1-9]\d{0,12})\.\d{2}$/.test(value))fail();
  const negative=value.startsWith("-");
  const [a,b]=value.replace(/^-/, "").split(".");
  const c=BigInt(a)*100n+BigInt(b);
  return negative?-c:c;
}
function amount(c:bigint):string{
  const negative=c<0n,abs=negative?-c:c;
  return (negative?"-":"")+(abs/100n).toString()+"."+
    (abs%100n).toString().padStart(2,"0");
}
function validDay(day:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<"2000-01-01")return false;
  const dt=new Date(day+"T00:00:00.000Z");
  return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===day;
}
function utcDay(day:string):Date{return new Date(day+"T00:00:00.000Z");}
function addDays(day:string,n:number):string{
  const d=utcDay(day);d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
function limits(period:ReportPeriod,key:string,today:string):
  {from:string,to:string,end:string}{
  if(!validDay(today))fail();
  if(period==="YEARLY"){
    if(!/^\d{4}$/.test(key)||key<"2000"||key>today.slice(0,4))fail();
    return {from:key+"-01-01",to:(Number(key)+1)+"-01-01",end:key+"-12-31"};
  }
  if(period==="MONTHLY"){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)||key>today.slice(0,7))fail();
    const y=Number(key.slice(0,4)),m=Number(key.slice(5));
    const next=m===12?String(y+1)+"-01-01":
      y+"-"+String(m+1).padStart(2,"0")+"-01";
    return {from:key+"-01",to:next,end:addDays(next,-1)};
  }
  if(!validDay(key)||key>today)fail();
  if(period==="DAILY")return {from:key,to:addDays(key,1),end:key};
  if(period==="WEEKLY"&&utcDay(key).getUTCDay()===1)
    return {from:key,to:addDays(key,7),end:addDays(key,6)};
  fail();
}
interface Subtotal{
  externalIn:bigint;externalOut:bigint;opIn:bigint;opOut:bigint;
  transfer:bigint;unresolved:number;
}
function blank():Subtotal{
  return {externalIn:0n,externalOut:0n,opIn:0n,opOut:0n,
    transfer:0n,unresolved:0};
}
export function buildCashBasisManagementReport(
  options:{
    lines:readonly ClassifiedDayBookLine[];
    period:ReportPeriod;
    periodKey:string;
    today:string;
    /** Known but unreadable source entries. Never invent their amounts. */
    pendingSourceRows?:readonly {occurredOn:string;reference:string}[];
  }
):CashBasisReport{
  const {lines,period,periodKey,today}=options;
  if(!Array.isArray(lines)||!["DAILY","WEEKLY","MONTHLY","YEARLY"].includes(period))
    fail();
  // Validate the entire unsaved ledger, not only rows in this report window.
  calculateDayBook({openingCashLkr:null,openingBankLkr:null,lines});
  const {from,to,end}=limits(period,periodKey,today);
  if(options.pendingSourceRows!==undefined&&
     !Array.isArray(options.pendingSourceRows))fail();
  let cashIn=0n,cashOut=0n,bankIn=0n,bankOut=0n;
  let externalIn=0n,externalOut=0n,opIn=0n,opOut=0n;
  let transfers=0n,nonPnl=0n,unresolved=0n,unresolvedCount=0;
  const categories=new Map<AccountingCode,{amount:bigint,count:number}>();
  const periodBuckets=new Map<string,Subtotal>();
  for(const line of lines){
    if(line.occurredOn<from||line.occurredOn>=to)continue;
    // A user cannot post a future-dated line into a current report.
    if(line.occurredOn>today)fail();
    const money=cents(line.amountLkr),op=line.operation;
    const transfer=transferOps.has(op);
    const code=line.reportCode??"UNCLASSIFIED";
    if(!isValidAccountingCode(code))fail();
    const direction=accountingDirection(code);
    if(transfer ? code!=="TRANSFER"&&code!=="UNCLASSIFIED" :
       code==="TRANSFER")fail();
    if(!transfer &&
      ((direction==="RECEIPT"&&!receiptOps.has(op))||
       (direction==="PAYMENT"&&!paymentOps.has(op))))fail();
    const treatment=recommendedTreatment(code);
    if(!transfer&&code!=="UNCLASSIFIED"&&line.treatment!==treatment)
      fail(); // Reject contradictory report and cashbook classifications.
    const bucketKey=period==="YEARLY"
      ? line.occurredOn.slice(0,7):line.occurredOn;
    const bucket=periodBuckets.get(bucketKey)??blank();
    if(op==="CASH_RECEIPT")cashIn+=money;
    if(op==="CASH_PAYMENT")cashOut+=money;
    if(op==="BANK_RECEIPT")bankIn+=money;
    if(op==="BANK_PAYMENT")bankOut+=money;
    if(op==="CASH_TO_BANK"){cashOut+=money;bankIn+=money;}
    if(op==="BANK_TO_CASH"){cashIn+=money;bankOut+=money;}
    if(transfer){
      transfers+=money;bucket.transfer+=money;
    }else{
      const receipt=receiptOps.has(op);
      if(receipt){externalIn+=money;bucket.externalIn+=money;}
      else{externalOut+=money;bucket.externalOut+=money;}
      if(isOperatingCode(code)&&line.classificationConfirmed===true){
        if(revenues.has(code)){opIn+=money;bucket.opIn+=money;}
        else{opOut+=money;bucket.opOut+=money;}
        const existing=categories.get(code)??{amount:0n,count:0};
        existing.amount+=money;existing.count++;
        categories.set(code,existing);
      }else if(
        code==="UNCLASSIFIED"||code==="GRANT_NEEDS_REVIEW"||
        line.classificationConfirmed!==true||
        line.treatment==="REVIEW_REQUIRED"
      ){
        unresolved+=money;unresolvedCount++;bucket.unresolved++;
      }else {
        nonPnl+=money;
      }
    }
    periodBuckets.set(bucketKey,bucket);
  }
  let unknownAmountSourceCount=0;
  const seenSource=new Set<string>();
  for(const unknown of options.pendingSourceRows??[]){
    if(!unknown||!validDay(unknown.occurredOn)||
       typeof unknown.reference!=="string"||
       !/^[A-Za-z0-9/_-]{1,40}$/.test(unknown.reference))fail();
    const identity=unknown.occurredOn+"|"+unknown.reference.toUpperCase();
    if(seenSource.has(identity))fail();
    seenSource.add(identity);
    if(unknown.occurredOn<from||unknown.occurredOn>=to)continue;
    // The user must enter and individually review a real corresponding
    // voucher before this *source evidence gap* is considered resolved.
    const resolved=lines.some(line=>
      line.occurredOn===unknown.occurredOn&&
      line.voucherRef.toUpperCase()===unknown.reference.toUpperCase()&&
      line.classificationConfirmed===true&&
      line.reportCode!=="UNCLASSIFIED"&&
      line.reportCode!=="GRANT_NEEDS_REVIEW"
    );
    if(resolved)continue;
    unknownAmountSourceCount++;unresolvedCount++;
    const bucketKey=period==="YEARLY"?
      unknown.occurredOn.slice(0,7):unknown.occurredOn;
    const bucket=periodBuckets.get(bucketKey)??blank();
    bucket.unresolved++;
    periodBuckets.set(bucketKey,bucket);
  }
  if(period==="YEARLY"){
    for(let m=1;m<=12;m++){
      const key=periodKey+"-"+String(m).padStart(2,"0");
      if(!periodBuckets.has(key))periodBuckets.set(key,blank());
    }
  }else if(period==="WEEKLY"||period==="MONTHLY"){
    for(let day=from;day<to;day=addDays(day,1))
      if(!periodBuckets.has(day))periodBuckets.set(day,blank());
  }else if(!periodBuckets.has(from))periodBuckets.set(from,blank());
  const breakdown=[...periodBuckets.entries()].sort(([a],[b])=>a.localeCompare(b))
    .map(([p,b]):CashBasisPeriodBreakdown=>({
      period:p,externalInLkr:amount(b.externalIn),
      externalOutLkr:amount(b.externalOut),
      includedOperatingInLkr:amount(b.opIn),
      includedOperatingOutLkr:amount(b.opOut),
      transferLkr:amount(b.transfer),needsReviewEntries:b.unresolved,
    }));
  const categoryTotals=[...categories.entries()]
    .sort(([a],[b])=>a.localeCompare(b))
    .map(([code,c]):CashBasisCategoryTotal=>({
      code,label:code,amountLkr:amount(c.amount),entryCount:c.count,
    }));
  const complete=unresolvedCount===0;
  return {
    period,periodKey,periodStart:from,periodEnd:end,
    cashReceivedLkr:amount(cashIn),cashPaidLkr:amount(cashOut),
    bankReceivedLkr:amount(bankIn),bankPaidLkr:amount(bankOut),
    externalReceiptsLkr:amount(externalIn),
    externalPaymentsLkr:amount(externalOut),transfersLkr:amount(transfers),
    operatingIncomeIncludedLkr:amount(opIn),
    operatingExpenseIncludedLkr:amount(opOut),
    managementNetCandidateLkr:amount(opIn-opOut),
    nonPnlMovementsLkr:amount(nonPnl),
    unresolvedMovementsLkr:amount(unresolved),
    unresolvedEntryCount:unresolvedCount,
    unknownAmountSourceCount,
    categoryTotals,breakdown,
    isCompleteForManagementCashBasis:complete,
    status:complete?"MANAGEMENT_CASH_BASIS_DRAFT":"REVIEW_REQUIRED",
    reportBasis:"CASH_BASIS_MANAGEMENT_PREVIEW",
    isStatutoryProfitAndLoss:false,isTaxCalculation:false,
    isBankReconciled:false,persisted:false,
  };
}
