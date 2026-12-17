/** F.17.7d — LOAN CALCULATOR optional add-on, READ ONLY.
 * Interest figures are illustrative, not a lender quotation or accounting entry.
 * Enter annual interest in percentage with up to 2 decimals (e.g. 12.50).
 * Loan fees, taxes, insurance, variable rates and lender rounding excluded.
 */
export interface LoanInput {
  principalLkr:string;
  annualRatePercent:string;
  months:number;
  method:"REDUCING_BALANCE"|"FLAT_RATE";
}
export interface LoanPayment {
  installment:number;
  principalLkr:string;
  interestLkr:string;
  paymentLkr:string;
  remainingLkr:string;
}
export interface LoanPreview {
  method:LoanInput["method"];
  schedule:LoanPayment[];
  totalPrincipalLkr:string;
  totalInterestLkr:string;
  totalPaymentLkr:string;
  isEstimate:true;
  accountingEntryAuthorized:false;
  lenderPaymentAuthorized:false;
}
export class LoanReviewError extends Error{
  constructor(public readonly code:string){super(code);this.name="LoanReviewError";}
}
const money=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const rate=/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/;
function parseMoney(s:string):bigint{
  if(typeof s!=="string"||!money.test(s))throw new LoanReviewError("INVALID_PRINCIPAL");
  const [major,minor]=s.split(".");
  const result=BigInt(major)*100n+BigInt(minor);
  if(result<1n||result>999999999999n)throw new LoanReviewError("INVALID_PRINCIPAL");
  return result;
}
function fmt(x:bigint):string{return (x/100n).toString()+"."+(x%100n).toString().padStart(2,"0");}
function interest(balance:bigint,rateBp:bigint):bigint{
  // monthly interest: annual rate basis points / (12*10000), rounded half-up
  return (balance*rateBp+60000n)/120000n;
}
export function calculateLoanPreview(input:LoanInput):LoanPreview {
  if(!input||!Number.isSafeInteger(input.months)||input.months<1||input.months>360||
    !["FLAT_RATE","REDUCING_BALANCE"].includes(input.method)||
    typeof input.annualRatePercent!=="string"||!rate.test(input.annualRatePercent))
    throw new LoanReviewError("INVALID_TERMS");
  const principal=parseMoney(input.principalLkr);
  const [whole,fraction=""]=input.annualRatePercent.split(".");
  const bp=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
  if(bp>10000n)throw new LoanReviewError("RATE_OUT_OF_RANGE");
  const months=BigInt(input.months);
  const totalFlatInterest=input.method==="FLAT_RATE"
    ?(principal*bp*months+60000n)/120000n:0n;
  // EMI computed with number only for initial installment estimate.
  // Actual interest, principal and totals are reconciled using integer cents.
  const monthlyRate=Number(bp)/120000;
  const basePayment=input.method==="REDUCING_BALANCE"
    ?(bp===0n?Number(principal)/input.months:
      Number(principal)*monthlyRate/(1-Math.pow(1+monthlyRate,-input.months)))
    :Number(principal+totalFlatInterest)/input.months;
  if(!Number.isFinite(basePayment)||basePayment<=0)
    throw new LoanReviewError("INVALID_TERMS");
  const estimatedPayment=BigInt(Math.round(basePayment));
  let outstanding=principal,totalInterest=0n,totalPayment=0n;
  const schedule:LoanPayment[]=[];
  for(let i=1;i<=input.months;i++){
    const interestCents=input.method==="FLAT_RATE"
      ?totalFlatInterest/months+(BigInt(i)<=totalFlatInterest%months?1n:0n)
      :interest(outstanding,bp);
    const principalPart=i===input.months?outstanding:
      input.method==="FLAT_RATE"
       ?principal/months+(BigInt(i)<=principal%months?1n:0n)
       :estimatedPayment>interestCents?estimatedPayment-interestCents:0n;
    if(principalPart<=0n || principalPart>outstanding)
      throw new LoanReviewError("AMORTIZATION_REQUIRES_REVIEW");
    const payment=principalPart+interestCents;
    outstanding-=principalPart;
    totalInterest+=interestCents;totalPayment+=payment;
    if(totalPayment>99999999999999n)
      throw new LoanReviewError("AMOUNT_LIMIT_EXCEEDED");
    schedule.push({installment:i,principalLkr:fmt(principalPart),
      interestLkr:fmt(interestCents),paymentLkr:fmt(payment),
      remainingLkr:fmt(outstanding)});
  }
  if(outstanding!==0n||totalPayment!==principal+totalInterest)
    throw new LoanReviewError("AMORTIZATION_REQUIRES_REVIEW");
  return {method:input.method,schedule,totalPrincipalLkr:fmt(principal),
    totalInterestLkr:fmt(totalInterest),totalPaymentLkr:fmt(totalPayment),
    isEstimate:true,accountingEntryAuthorized:false,lenderPaymentAuthorized:false};
}
