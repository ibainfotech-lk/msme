import type {DailyReport,DaySummary} from "./saved-daybook-api";

/** A persisted summary uses *only* the authoritative canonical MySQL daily endpoint. */
export type SavedReportPeriod="DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY";
export interface SavedReportRange{
  period:SavedReportPeriod;
  requestedFrom:string;requestedThrough:string;
  from:string;through:string;
  clippedAtOpening:boolean;clippedAtToday:boolean;
}
function dateOnly(day:string):Date{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error("PERIOD_BAD_DATE");
  const at=new Date(day+"T00:00:00.000Z");
  if(Number.isNaN(at.getTime())||at.toISOString().slice(0,10)!==day)
    throw Error("PERIOD_BAD_DATE");
  return at;
}
function iso(day:Date):string{
  return day.toISOString().slice(0,10);
}
export function persistedReportRange(input:{
  period:SavedReportPeriod;anchor:string;openingDate:string;today:string;
}):SavedReportRange{
  const {period,anchor,openingDate,today}=input;
  const a=dateOnly(anchor),o=dateOnly(openingDate),now=dateOnly(today);
  if(a.getTime()<o.getTime()||a.getTime()>now.getTime()||
     o.getTime()>now.getTime())
    throw Error("PERIOD_OUT_OF_BOUNDS");
  let requestedFrom=anchor,requestedThrough=anchor;
  if(period==="WEEKLY"){
    const monday=new Date(a);
    monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    requestedFrom=iso(monday);
    const sunday=new Date(monday);sunday.setUTCDate(sunday.getUTCDate()+6);
    requestedThrough=iso(sunday);
  }else if(period==="MONTHLY"){
    requestedFrom=anchor.slice(0,7)+"-01";
    const end=new Date(Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+1,0));
    requestedThrough=iso(end);
  }else if(period==="YEARLY"){
    requestedFrom=anchor.slice(0,4)+"-01-01";
    requestedThrough=anchor.slice(0,4)+"-12-31";
  }else if(period!=="DAILY"){
    throw Error("PERIOD_BAD_PERIOD");
  }
  const from=requestedFrom<openingDate?openingDate:requestedFrom;
  const through=requestedThrough>today?today:requestedThrough;
  if(from>through)throw Error("PERIOD_OUT_OF_BOUNDS");
  return {
    period,requestedFrom,requestedThrough,from,through,
    clippedAtOpening:from!==requestedFrom,
    clippedAtToday:through!==requestedThrough,
  };
}
function cents(s:string):bigint{
  if(!/^-?(?:0|[1-9][0-9]*)\.\d{2}$/.test(s))throw Error("PERIOD_BAD_MONEY");
  const negative=s.startsWith("-");
  const [a,b]=s.replace("-","").split(".");
  const v=BigInt(a)*100n+BigInt(b);
  return negative?-v:v;
}
function lkr(value:bigint):string{
  const n=value<0n?-value:value;
  return (value<0n?"-":"")+String(n/100n)+"."+String(n%100n).padStart(2,"0");
}
function sum(days:readonly DaySummary[],key:keyof DaySummary):bigint{
  return days.reduce((acc,day)=>acc+cents(String(day[key])),0n);
}
export interface PersistedPeriodTotals{
  range:SavedReportRange;
  cashOpeningLkr:string;cashReceivedLkr:string;
  cashPaidLkr:string;cashClosingLkr:string;
  bankOpeningLkr:string;bankReceivedLkr:string;
  bankPaidLkr:string;bankClosingLkr:string;
  internalTransferLkr:string;
  externalReceiptsLkr:string;externalPaymentsLkr:string;
  reviewedOperatingReceiptsLkr:string;reviewedOperatingPaymentsLkr:string;
  partialManagementNetLkr:string;
  incompleteEntryCount:number;
  status:"REVIEW_REQUIRED"|"OPERATOR_CLASSIFIED_DRAFT";
  statutorilyApproved:false;taxCalculated:false;bankReconciled:false;
  persisted:true;entryDates:readonly string[];
}
export function summarizePersistedPeriod(
  range:SavedReportRange,report:DailyReport
):PersistedPeriodTotals{
  const days=report.days;
  if(report.persistedTransactions!==true||report.isStatutoryProfitAndLoss!==false||
     report.isBankReconciled!==false||report.taxCalculated!==false||
     report.openingDate>range.from||!Array.isArray(days)||days.length===0)
    throw Error("PERIOD_INVALID_SOURCE");
  // The backend omits days without entries; first and last balances reflect
  // carry-forward from the full canonical ledger since the opening date.
  const first=days[0],last=days[days.length-1];
  if(days.some((d,i)=>d.date<range.from||d.date>range.through||
     (i>0&&days[i-1].date>=d.date)))
    throw Error("PERIOD_INVALID_SOURCE");
  const cr=sum(days,"cashReceivedLkr"),cp=sum(days,"cashPaidLkr");
  const br=sum(days,"bankReceivedLkr"),bp=sum(days,"bankPaidLkr");
  const transfer=sum(days,"transferLkr");
  const externalIn=cr+br-transfer,externalOut=cp+bp-transfer;
  if(externalIn<0n||externalOut<0n)throw Error("PERIOD_BROKEN_TRANSFER");
  // Both sides of the cash/bank transfer have to cancel in combined balances.
  const openingCombined=cents(first.cashOpeningLkr)+cents(first.bankOpeningLkr);
  const closingCombined=cents(last.cashClosingLkr)+cents(last.bankClosingLkr);
  if(openingCombined+externalIn-externalOut!==closingCombined)
    throw Error("PERIOD_BALANCE_MISMATCH");
  const operatingIn=cents(report.includedOperatingReceiptsLkr);
  const operatingOut=cents(report.includedOperatingPaymentsLkr);
  const net=cents(report.draftManagementNetLkr);
  if(operatingIn-operatingOut!==net||report.incompleteEntryCount<0||
     !Number.isSafeInteger(report.incompleteEntryCount))
    throw Error("PERIOD_NET_MISMATCH");
  return {
    range,
    cashOpeningLkr:first.cashOpeningLkr,
    cashReceivedLkr:lkr(cr),cashPaidLkr:lkr(cp),
    cashClosingLkr:last.cashClosingLkr,
    bankOpeningLkr:first.bankOpeningLkr,
    bankReceivedLkr:lkr(br),bankPaidLkr:lkr(bp),
    bankClosingLkr:last.bankClosingLkr,
    internalTransferLkr:lkr(transfer),
    externalReceiptsLkr:lkr(externalIn),
    externalPaymentsLkr:lkr(externalOut),
    reviewedOperatingReceiptsLkr:lkr(operatingIn),
    reviewedOperatingPaymentsLkr:lkr(operatingOut),
    partialManagementNetLkr:lkr(net),
    incompleteEntryCount:report.incompleteEntryCount,
    status:report.incompleteEntryCount>0?"REVIEW_REQUIRED":"OPERATOR_CLASSIFIED_DRAFT",
    statutorilyApproved:false,taxCalculated:false,bankReconciled:false,
    persisted:true,entryDates:days.map(d=>d.date)
  };
}
