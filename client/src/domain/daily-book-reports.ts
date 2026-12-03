/**
 * F.17.6b — cash-basis RECEIPTS/PAYMENTS and operating-surplus CANDIDATE
 * from user-entered daily-book preview rows. NOT an official P&L.
 *
 * No data loading, no storage, no taxes, no bank reconciliation, no accrual
 * adjustments, no source import. Each report is generated from the exact
 * selected UNSAVED rows only; unknown source amounts are never assumed zero.
 */
import {
  calculateDayBook,type DayBookInput,type DayBookInputLine,
  type DayBookOperation,type DayBookTreatment,
} from "./daily-book";

export type DraftPeriod="DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY";
export interface DraftReportAmounts{
  cashReceivedLkr:string;cashPaidLkr:string;
  bankReceivedLkr:string;bankPaidLkr:string;
  externalReceivedLkr:string;externalPaidLkr:string;
  netExternalMovementLkr:string;
  internalTransferLkr:string;
  candidateOperatingIncomeLkr:string;
  candidateOperatingExpenseLkr:string;
  candidateOperatingSurplusLkr:string;
  provisionalNonOperatingLkr:string;
  needsClassificationLkr:string;
}
export interface DraftReportGroup extends DraftReportAmounts {
  periodKey:string;
  count:number;
  pendingReviewCount:number;
  candidateRows:number;
  nonOperatingRows:number;
  /**
   * No number from this report is an approved financial statement.
   * Classified candidates may omit accruals/depreciation/inventory.
   */
  pnlStatementReady:false;
}
export interface DraftBookReport {
  daily:DraftReportGroup[];
  weekly:DraftReportGroup[];
  monthly:DraftReportGroup[];
  yearly:DraftReportGroup[];
  grandTotal:DraftReportGroup;
  reportStatus:"DRAFT_INCOMPLETE";
  sourceDataVerified:false;
  profitAndLossStatementGenerated:false;
  taxCalculated:false;
  unclassifiedRows:number;
  noPeriodOpeningBalanceClaims:true;
}
interface Cents {
  cr:bigint;cp:bigint;br:bigint;bp:bigint;
  externalIn:bigint;externalOut:bigint;transfer:bigint;
  incomeCandidate:bigint;expenseCandidate:bigint;
  nonOperating:bigint;needsClassification:bigint;
  count:number;pendingReviewCount:number;
  candidateRows:number;nonOperatingRows:number;
}
function empty():Cents {
  return {
    cr:0n,cp:0n,br:0n,bp:0n,
    externalIn:0n,externalOut:0n,transfer:0n,
    incomeCandidate:0n,expenseCandidate:0n,
    nonOperating:0n,needsClassification:0n,
    count:0,pendingReviewCount:0,candidateRows:0,nonOperatingRows:0
  };
}
function amount(value:string):bigint{
  const [a,b]=value.split(".");
  return BigInt(a)*100n+BigInt(b);
}
function lkr(value:bigint):string {
  const positive=value<0n?-value:value;
  return (value<0n?"-":"")+(positive/100n).toString()+"."+
    (positive%100n).toString().padStart(2,"0");
}
function group(value:Cents,periodKey:string):DraftReportGroup {
  return {
    periodKey,cashReceivedLkr:lkr(value.cr),cashPaidLkr:lkr(value.cp),
    bankReceivedLkr:lkr(value.br),bankPaidLkr:lkr(value.bp),
    externalReceivedLkr:lkr(value.externalIn),
    externalPaidLkr:lkr(value.externalOut),
    netExternalMovementLkr:lkr(value.externalIn-value.externalOut),
    internalTransferLkr:lkr(value.transfer),
    candidateOperatingIncomeLkr:lkr(value.incomeCandidate),
    candidateOperatingExpenseLkr:lkr(value.expenseCandidate),
    candidateOperatingSurplusLkr:lkr(value.incomeCandidate-value.expenseCandidate),
    provisionalNonOperatingLkr:lkr(value.nonOperating),
    needsClassificationLkr:lkr(value.needsClassification),
    count:value.count,pendingReviewCount:value.pendingReviewCount,
    candidateRows:value.candidateRows,nonOperatingRows:value.nonOperatingRows,
    pnlStatementReady:false,
  };
}
function weekStart(day:string):string {
  const d=new Date(day+"T00:00:00.000Z");
  const mondayOffset=(d.getUTCDay()+6)%7;
  d.setUTCDate(d.getUTCDate()-mondayOffset);
  return d.toISOString().slice(0,10);
}
function transfer(op:DayBookOperation):boolean{
  return op==="CASH_TO_BANK"||op==="BANK_TO_CASH";
}
function apply(summary:Cents,line:DayBookInputLine):void {
  const n=amount(line.amountLkr);
  summary.count++;
  const type=line.operation;
  if(type==="CASH_RECEIPT"||type==="BANK_TO_CASH")summary.cr+=n;
  if(type==="CASH_PAYMENT"||type==="CASH_TO_BANK")summary.cp+=n;
  if(type==="BANK_RECEIPT"||type==="CASH_TO_BANK")summary.br+=n;
  if(type==="BANK_PAYMENT"||type==="BANK_TO_CASH")summary.bp+=n;
  if(transfer(type)){
    summary.transfer+=n;
    return;
  }
  const incoming=type==="CASH_RECEIPT"||type==="BANK_RECEIPT";
  if(incoming)summary.externalIn+=n;
  else summary.externalOut+=n;
  const treatment:DayBookTreatment=line.treatment;
  if(treatment==="OPERATING_CANDIDATE"){
    if(incoming)summary.incomeCandidate+=n;
    else summary.expenseCandidate+=n;
    summary.candidateRows++;
  }else if(treatment==="NON_PNL_PROVISIONAL"){
    summary.nonOperating+=n;
    summary.nonOperatingRows++;
  }else{
    summary.needsClassification+=n;
    summary.pendingReviewCount++;
  }
}
function put(map:Map<string,Cents>,key:string,line:DayBookInputLine):void {
  const current=map.get(key)??empty();
  apply(current,line);
  map.set(key,current);
}
function sorted(map:Map<string,Cents>):DraftReportGroup[]{
  return [...map.entries()].sort(([a],[b])=>a.localeCompare(b))
    .map(([key,value])=>group(value,key));
}
export function calculateDraftBookReports(input:DayBookInput):DraftBookReport {
  // Reuse ledger validation first: no duplicated voucher IDs, impossible
  // dates, malformed money, unsupported flow types or bogus transfers.
  const preview=calculateDayBook(input);
  const daily=new Map<string,Cents>();
  const weekly=new Map<string,Cents>();
  const monthly=new Map<string,Cents>();
  const yearly=new Map<string,Cents>();
  const grand=empty();
  for(const row of preview.rows){
    const date=row.occurredOn;
    apply(grand,row);
    put(daily,date,row);
    put(weekly,weekStart(date),row);
    put(monthly,date.slice(0,7),row);
    put(yearly,date.slice(0,4),row);
  }
  return {
    daily:sorted(daily),weekly:sorted(weekly),
    monthly:sorted(monthly),yearly:sorted(yearly),
    grandTotal:group(grand,"ALL_PREVIEW_ROWS"),
    reportStatus:"DRAFT_INCOMPLETE",
    sourceDataVerified:false,
    profitAndLossStatementGenerated:false,
    taxCalculated:false,
    unclassifiedRows:grand.pendingReviewCount,
    noPeriodOpeningBalanceClaims:true,
  };
}
