/**
 * F.17.6a — PURE daily cash-and-bank book preview based on the uploaded
 * handwritten two-column Tamil cash/bank ledger (2026-12-03).
 *
 * - No database, HTTP, browser storage, banking integration or mutation.
 * - All amounts exact integer cents; no floating-point accounting.
 * - Opening balances must be supplied by the operator; never invented from
 *   a partial ledger or derived from cash movement alone.
 * - A cash<->bank transfer is a single paired, zero-sum event and never
 *   counted as external operating receipts or operating payments.
 * - Operating classification is a user-selected *candidate*, NOT an
 *   approved P&L statement, tax calculation or depreciation treatment.
 */
export type DayBookOperation =
  "CASH_RECEIPT" | "CASH_PAYMENT" |
  "BANK_RECEIPT" | "BANK_PAYMENT" |
  "CASH_TO_BANK" | "BANK_TO_CASH";
export type DayBookTreatment =
  "OPERATING_CANDIDATE" | "NON_PNL_PROVISIONAL" | "REVIEW_REQUIRED";
export interface DayBookInputLine {
  id:string;
  occurredOn:string;
  details:string;
  voucherRef:string;
  operation:DayBookOperation;
  amountLkr:string;
  treatment:DayBookTreatment;
  /** Optional F.17.6b review metadata; not an approved accounting posting. */
  reportCode?:string;
  classificationConfirmed?:boolean;
}
export interface DayBookInput {
  openingCashLkr:string|null;
  openingBankLkr:string|null;
  lines:readonly DayBookInputLine[];
}
export interface DayBookLine extends DayBookInputLine {
  treatmentForDisplay:DayBookTreatment | "TRANSFER";
  cashReceivedLkr:string;
  cashPaidLkr:string;
  cashBalanceLkr:string|null;
  bankReceivedLkr:string;
  bankPaidLkr:string;
  bankBalanceLkr:string|null;
  negativeCashWarning:boolean;
}
export interface DayBookTotals {
  cashReceivedLkr:string;
  cashPaidLkr:string;
  bankReceivedLkr:string;
  bankPaidLkr:string;
  externalReceivedLkr:string;
  externalPaidLkr:string;
  operatingReceiptsCandidateLkr:string;
  operatingPaymentsCandidateLkr:string;
  unclassifiedAmountLkr:string;
  transferAmountLkr:string;
  openingCashLkr:string|null;
  openingBankLkr:string|null;
  closingCashLkr:string|null;
  closingBankLkr:string|null;
  balancesAreVerified:false;
  isProfitAndLossStatement:false;
  isBankReconciled:false;
}
/** One day's movement and balance, with next-day opening carried forward. */
export interface DayBookDailySummary {
  date:string;
  entryCount:number;
  openingCashLkr:string|null;
  openingBankLkr:string|null;
  cashReceivedLkr:string;
  cashPaidLkr:string;
  closingCashLkr:string|null;
  bankReceivedLkr:string;
  bankPaidLkr:string;
  closingBankLkr:string|null;
  transferAmountLkr:string;
}
export interface DayBookPreview {
  rows:DayBookLine[];
  dailySummaries:DayBookDailySummary[];
  totals:DayBookTotals;
  previewOnly:true;
  savedToDatabase:false;
  realCustomerTransactionsCreated:false;
}
export class DayBookPreviewError extends Error {
  readonly code:string;
  constructor(code:string) {
    super(code);
    this.code=code;
    this.name="DayBookPreviewError";
  }
}
const AMOUNT=/^(?:0|[1-9][0-9]{0,9})\.[0-9]{2}$/;
const ID=/^[A-Za-z0-9_-]{1,70}$/;
const VOUCHER=/^[A-Za-z0-9][A-Za-z0-9/_-]{0,39}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const OPERATIONS=new Set<DayBookOperation>([
  "CASH_RECEIPT","CASH_PAYMENT","BANK_RECEIPT","BANK_PAYMENT",
  "CASH_TO_BANK","BANK_TO_CASH",
]);
const TREATMENTS=new Set<DayBookTreatment>([
  "OPERATING_CANDIDATE","NON_PNL_PROVISIONAL","REVIEW_REQUIRED",
]);
function fail(code:string):never {throw new DayBookPreviewError(code);}
function toCents(value:string,positive:boolean):bigint{
  if(typeof value!=="string"||!AMOUNT.test(value))
    fail("INVALID_DAYBOOK_AMOUNT");
  const [whole,minor]=value.split(".");
  const cents=BigInt(whole)*100n+BigInt(minor);
  if(positive&&cents===0n)fail("DAYBOOK_AMOUNT_REQUIRED");
  return cents;
}
function asLkr(cents:bigint):string{
  const abs=cents<0n?-cents:cents;
  return (cents<0n?"-":"")+(abs/100n).toString()+"."+
    (abs%100n).toString().padStart(2,"0");
}
function show(cents:bigint|null):string|null{
  return cents===null?null:asLkr(cents);
}
function validDay(value:string):boolean{
  if(typeof value!=="string"||!DATE.test(value)||value<"2000-01-01")
    return false;
  const d=new Date(value+"T00:00:00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function isTransfer(op:DayBookOperation):boolean{
  return op==="CASH_TO_BANK"||op==="BANK_TO_CASH";
}

/** Calculate a whole preview from user-entered movements, not saved entries. */
export function calculateDayBook(input:DayBookInput):DayBookPreview {
  if(!input||!Array.isArray(input.lines)||input.lines.length>200)
    fail("DAYBOOK_PREVIEW_LIMIT");
  const openingCash=input.openingCashLkr===null?null:
    toCents(input.openingCashLkr,false);
  const openingBank=input.openingBankLkr===null?null:
    toCents(input.openingBankLkr,false);
  let cash=openingCash,bank=openingBank;
  const seenIds=new Set<string>(),seenRefs=new Set<string>();
  let cashIn=0n,cashOut=0n,bankIn=0n,bankOut=0n;
  let externalIn=0n,externalOut=0n,operatingIn=0n,operatingOut=0n;
  let unclassified=0n,transfers=0n;
  const sorted=input.lines.map((line,index)=>({line,index})).sort(
    (a,b)=>a.line.occurredOn.localeCompare(b.line.occurredOn)||a.index-b.index
  );
  const rows:DayBookLine[]=[];
  for(const {line} of sorted){
    if(!line||typeof line!=="object"||!ID.test(line.id??"")||
       !validDay(line.occurredOn)||
       typeof line.details!=="string"||!line.details.trim()||
       line.details.trim().length>250||
       typeof line.voucherRef!=="string"||
       (line.voucherRef!==""&&!VOUCHER.test(line.voucherRef))||
       !OPERATIONS.has(line.operation)||
       !TREATMENTS.has(line.treatment)){
      fail("INVALID_DAYBOOK_ENTRY");
    }
    if(seenIds.has(line.id))fail("DUPLICATE_DAYBOOK_ENTRY");
    seenIds.add(line.id);
    const normalizedReference=line.voucherRef.toUpperCase();
    if(normalizedReference){
      if(seenRefs.has(normalizedReference))
        fail("DUPLICATE_DAYBOOK_VOUCHER");
      seenRefs.add(normalizedReference);
    }
    const amount=toCents(line.amountLkr,true);
    const transfer=isTransfer(line.operation);
    if(transfer&&line.treatment!=="NON_PNL_PROVISIONAL")
      fail("TRANSFER_MUST_BE_NON_PNL");
    let cr=0n,cp=0n,br=0n,bp=0n;
    switch(line.operation){
      case "CASH_RECEIPT":cr=amount;break;
      case "CASH_PAYMENT":cp=amount;break;
      case "BANK_RECEIPT":br=amount;break;
      case "BANK_PAYMENT":bp=amount;break;
      case "CASH_TO_BANK":cp=amount;br=amount;break;
      case "BANK_TO_CASH":bp=amount;cr=amount;break;
    }
    cashIn+=cr;cashOut+=cp;bankIn+=br;bankOut+=bp;
    if(cash!==null)cash+=cr-cp;
    if(bank!==null)bank+=br-bp;
    if(transfer){
      transfers+=amount;
    }else{
      externalIn+=cr+br;externalOut+=cp+bp;
      if(line.treatment==="OPERATING_CANDIDATE"){
        operatingIn+=cr+br;operatingOut+=cp+bp;
      }else if(line.treatment==="REVIEW_REQUIRED"){
        unclassified+=amount;
      }
    }
    rows.push({
      ...line,details:line.details.trim(),
      voucherRef:normalizedReference,
      treatmentForDisplay:transfer?"TRANSFER":line.treatment,
      cashReceivedLkr:asLkr(cr),cashPaidLkr:asLkr(cp),
      cashBalanceLkr:show(cash),
      bankReceivedLkr:asLkr(br),bankPaidLkr:asLkr(bp),
      bankBalanceLkr:show(bank),
      negativeCashWarning:cash!==null&&cash<0n,
    });
  }
  // Daily carry-forward: each next day's opening is precisely the previous
  // entered day's closing balance. A skipped date has no money movement.
  // Unknown beginning balances remain null throughout, never fabricated.
  const dailySummaries:DayBookDailySummary[]=[];
  let day:string|null=null;
  let activeCashIn=0n,activeCashOut=0n,activeBankIn=0n,activeBankOut=0n;
  let activeTransfers=0n,activeEntries=0;
  let dayOpeningCash=openingCash,dayOpeningBank=openingBank;
  let dayClosingCash=openingCash,dayClosingBank=openingBank;
  const flush=()=>{
    if(day===null)return;
    dailySummaries.push({
      date:day,entryCount:activeEntries,
      openingCashLkr:show(dayOpeningCash),
      openingBankLkr:show(dayOpeningBank),
      cashReceivedLkr:asLkr(activeCashIn),
      cashPaidLkr:asLkr(activeCashOut),
      closingCashLkr:show(dayClosingCash),
      bankReceivedLkr:asLkr(activeBankIn),
      bankPaidLkr:asLkr(activeBankOut),
      closingBankLkr:show(dayClosingBank),
      transferAmountLkr:asLkr(activeTransfers),
    });
  };
  for(const row of rows){
    if(row.occurredOn!==day){
      flush();
      day=row.occurredOn;
      dayOpeningCash=dayClosingCash;
      dayOpeningBank=dayClosingBank;
      activeCashIn=0n;activeCashOut=0n;
      activeBankIn=0n;activeBankOut=0n;
      activeTransfers=0n;activeEntries=0;
    }
    activeEntries++;
    activeCashIn+=toCents(row.cashReceivedLkr,false);
    activeCashOut+=toCents(row.cashPaidLkr,false);
    activeBankIn+=toCents(row.bankReceivedLkr,false);
    activeBankOut+=toCents(row.bankPaidLkr,false);
    dayClosingCash=row.cashBalanceLkr===null?null:
      dayClosingCash===null?null:
      dayClosingCash+toCents(row.cashReceivedLkr,false)-
      toCents(row.cashPaidLkr,false);
    dayClosingBank=row.bankBalanceLkr===null?null:
      dayClosingBank===null?null:
      dayClosingBank+toCents(row.bankReceivedLkr,false)-
      toCents(row.bankPaidLkr,false);
    if(isTransfer(row.operation)){
      activeTransfers+=toCents(row.operation==="CASH_TO_BANK"
        ?row.cashPaidLkr:row.bankPaidLkr,false);
    }
  }
  flush();
  return {
    rows,
    dailySummaries,
    totals:{
      cashReceivedLkr:asLkr(cashIn),cashPaidLkr:asLkr(cashOut),
      bankReceivedLkr:asLkr(bankIn),bankPaidLkr:asLkr(bankOut),
      externalReceivedLkr:asLkr(externalIn),
      externalPaidLkr:asLkr(externalOut),
      operatingReceiptsCandidateLkr:asLkr(operatingIn),
      operatingPaymentsCandidateLkr:asLkr(operatingOut),
      unclassifiedAmountLkr:asLkr(unclassified),
      transferAmountLkr:asLkr(transfers),
      openingCashLkr:show(openingCash),openingBankLkr:show(openingBank),
      closingCashLkr:show(cash),closingBankLkr:show(bank),
      balancesAreVerified:false,isProfitAndLossStatement:false,
      isBankReconciled:false,
    },
    previewOnly:true,savedToDatabase:false,realCustomerTransactionsCreated:false,
  };
}
