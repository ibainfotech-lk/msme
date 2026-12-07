/**
 * F.17.6d development-only client for F.17.6c canonical cash/bank API.
 * NEVER auto-import an example, auto-create an opening, or replay unknown
 * entries after errors. The server always owns membership and hold decisions.
 */
export type BookOperation =
  | "CASH_RECEIPT" | "CASH_PAYMENT"
  | "BANK_RECEIPT" | "BANK_PAYMENT"
  | "CASH_TO_BANK" | "BANK_TO_CASH";
export type BookClassification =
  | "UNREVIEWED" | "OPERATING_CANDIDATE" | "NON_PNL_PROVISIONAL";
export interface OpeningInput{
  openingOn:string;cashLkr:string;bankLkr:string;
}
export interface EntryInput{
  occurredOn:string;operation:BookOperation;amountLkr:string;
  description:string;category:string;voucherReference:string|null;
  classification:BookClassification;classificationReviewed:boolean;
  cashConfirmed:true;idempotencyKey:string;
}
export interface BookEntry{
  id:string;occurredOn:string;account:"CASH"|"BANK";
  direction:"INCOME"|"EXPENSE";
  kind:string;amountLkr:string;voucherReference:string|null;
  transferGroupId:string|null;category:string;description:string;
  classificationReviewed:boolean;invoiceId:string|null;invoiceNumber:string|null;
}
export interface DaySummary{
  date:string;cashOpeningLkr:string;cashReceivedLkr:string;
  cashPaidLkr:string;cashClosingLkr:string;
  bankOpeningLkr:string;bankReceivedLkr:string;
  bankPaidLkr:string;bankClosingLkr:string;
  transferLkr:string;unreviewedCount:number;
}
export interface DailyReport{
  openingDate:string;days:DaySummary[];
  includedOperatingReceiptsLkr:string;
  includedOperatingPaymentsLkr:string;
  draftManagementNetLkr:string;incompleteEntryCount:number;
  isStatutoryProfitAndLoss:false;isBankReconciled:false;
  taxCalculated:false;persistedTransactions:true;
}
export interface SavedEntriesResponse{
  items:BookEntry[];mode:"FULL";complete:true;
}
export interface SaveResponse{
  created:boolean;replayed:boolean;transactionIds:string[];
  transferGroupId:string|null;count:number;
  reportGenerated:false;invoiceCreated:false;subscriptionActivated:false;
}
export interface OpeningResponse extends OpeningInput{
  created:boolean;
}
/** Invoice issuance consumes a monthly slot but is not a cash receipt. */
export interface InvoiceCashOverview{
  month:string;limit:number;used:number;remainingSlots:number;
  warningAt28:boolean;totalInvoicedLkr:string;totalCollectedLkr:string;
  totalOutstandingLkr:string;cashPostingFromIssuance:false;
  source:"CANONICAL_LEDGER_ALLOCATIONS";
  invoices:Array<{
    invoiceId:string;invoiceNumber:string;issuedOn:string;customerName:string;
    totalLkr:string;paidLkr:string;remainingLkr:string;
    collectionStatus:"UNPAID"|"PARTIALLY_PAID"|"PAID";
  }>;
}
export interface InvoiceCollectionInput{
  invoiceId:string;occurredOn:string;account:"CASH"|"BANK";
  amountLkr:string;voucherReference:string|null;
  idempotencyKey:string;cashConfirmed:true;
}
export interface InvoiceCollectionResponse{
  created:boolean;replayed:boolean;invoiceId:string;
  cashTransactionId:string;invoiceNumber:string;account:"CASH"|"BANK";
  paidLkr:string;remainingLkr:string;fullyPaid:boolean;
  source:"OPERATOR_CONFIRMED";invoiceIssuedNoCash:true;
}

export class DayBookApiError extends Error{
  readonly code:string;readonly status:number;
  constructor(code:string,status:number){
    super(code);this.code=code;this.status=status;
    this.name="DayBookApiError";
  }
}
export function normalizeLkr(value:string,allowZero=false):string|null{
  const s=value.trim();
  if(!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(s))return null;
  const [whole,fraction=""]=s.split(".");
  const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
  if(!allowZero&&cents===0n)return null;
  return whole+"."+fraction.padEnd(2,"0");
}
export function isBookTransfer(op:BookOperation):boolean{
  return op==="CASH_TO_BANK"||op==="BANK_TO_CASH";
}
export const operatingReceipts=[
  "SALES_INCOME","SERVICE_INCOME","OTHER_OPERATING_INCOME",
] as const;
export const operatingPayments=[
  "WAGES_EXPENSE","RENT_EXPENSE","UTILITIES_EXPENSE",
  "OPERATING_SUPPLIES_EXPENSE","OTHER_OPERATING_EXPENSE",
] as const;
export const nonPnlReceipts=[
  "OWNER_CAPITAL","LOAN_RECEIPT","STAFF_ADVANCE_RECOVERY",
] as const;
export const nonPnlPayments=[
  "OWNER_DRAWING","LOAN_PRINCIPAL_REPAYMENT",
  "ASSET_PURCHASE","STAFF_ADVANCE_PAYMENT",
] as const;
export function allowedCategories(
  operation:BookOperation,classification:BookClassification
):readonly string[]{
  if(isBookTransfer(operation))return ["INTERNAL_TRANSFER"];
  if(classification==="UNREVIEWED")return ["UNCLASSIFIED"];
  const receipt=operation.endsWith("_RECEIPT");
  if(classification==="OPERATING_CANDIDATE"){
    return receipt?operatingReceipts:operatingPayments;
  }
  return receipt?nonPnlReceipts:nonPnlPayments;
}
function root(businessId:string){
  return "/api/daily-book/businesses/"+encodeURIComponent(businessId);
}
async function request<T>(
  url:string,method:"GET"|"POST",data?:unknown
):Promise<T>{
  const response=await fetch(url,{
    method,credentials:"include",cache:"no-store",
    headers:method==="POST"?{"Content-Type":"application/json"}:undefined,
    body:data===undefined?undefined:JSON.stringify(data)
  });
  let result:unknown;
  try{result=await response.json();}catch{
    throw new DayBookApiError("DAYBOOK_INVALID_RESPONSE",response.status);
  }
  const obj=(result&&typeof result==="object"?result:null) as
    Record<string,unknown>|null;
  if(!obj||!response.ok||obj.success!==true){
    throw new DayBookApiError(
      typeof obj?.code==="string"?obj.code:"DAYBOOK_REQUEST_FAILED",
      response.status
    );
  }
  return obj as T;
}
function dateParams(date:string):string{
  const q=new URLSearchParams({from:date,through:date});
  return q.toString();
}
export const savedDailyBookApi={
  open:(businessId:string,data:OpeningInput)=>
    request<OpeningResponse>(root(businessId)+"/openings","POST",data),
  post:(businessId:string,data:EntryInput)=>
    request<SaveResponse>(root(businessId)+"/entries","POST",data),
  entries:(businessId:string,date:string)=>
    request<SavedEntriesResponse>(
      root(businessId)+"/entries?"+dateParams(date),"GET"
    ),
  report:(businessId:string,date:string)=>
    request<DailyReport>(
      root(businessId)+"/daily?"+dateParams(date),"GET"
    ),
  reportRange:(businessId:string,from:string,through:string)=>
    request<DailyReport>(
      root(businessId)+"/daily?"+
        new URLSearchParams({from,through}).toString(),"GET"
    ),
  invoiceCollections:(businessId:string,month:string)=>
    request<InvoiceCashOverview>(
      root(businessId)+"/invoice-collections?"+
        new URLSearchParams({month}).toString(),"GET"
    ),
  recordInvoiceCollection:(businessId:string,data:InvoiceCollectionInput)=>
    request<InvoiceCollectionResponse>(
      root(businessId)+"/invoice-collections","POST",data
    ),
};
