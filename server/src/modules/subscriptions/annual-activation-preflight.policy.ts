/**
 * F.17.7b — INTERNAL annual pre-activation review policy ONLY.
 *
 * No HTTP route, database migration, checkout write, subscription activation,
 * payment gateway call, monthly due posting or tax calculation is implemented.
 * In particular, a preflight success NEVER authorizes activation.
 *
 * The existing MockPaymentSettlementService deliberately rejects YEARLY
 * subscriptions; it MUST remain monthly-only until a separate, auditable
 * annual settlement transaction and annual prepayment/arrears design passes CI.
 */
import {
  quoteAnnualSubscription,
  type AnnualQuotePlan,
  type AnnualSubscriptionQuote,
  AnnualQuoteError,
} from "./annual-subscription-quote.policy";

export type AnnualPreflightRejection =
  | "ANNUAL_PREFLIGHT_DISABLED"
  | "ANNUAL_PREFLIGHT_INVALID_PLAN"
  | "ANNUAL_PREFLIGHT_INVALID_DATE"
  | "ANNUAL_PREFLIGHT_BUSINESS_CONTEXT_MISMATCH"
  | "ANNUAL_PREFLIGHT_EXISTING_SUBSCRIPTION"
  | "ANNUAL_PREFLIGHT_PENDING_FREE_OFFER"
  | "ANNUAL_PREFLIGHT_PAYMENT_ATTEMPTS_REQUIRE_REVIEW"
  | "ANNUAL_PREFLIGHT_CHECKOUT_INVALID"
  | "ANNUAL_PREFLIGHT_PAYMENT_INVALID"
  | "ANNUAL_PREFLIGHT_VERIFICATION_REQUIRED"
  | "ANNUAL_PREFLIGHT_UNTRUSTED_VERIFICATION"
  | "ANNUAL_PREFLIGHT_NOT_PAID"
  | "ANNUAL_PREFLIGHT_PRICE_MISMATCH"
  | "ANNUAL_PREFLIGHT_VERIFICATION_TIME_INVALID";

export interface ProposedAnnualCheckout {
  id:string;
  businessId:string;
  sourceMonthlyPlanCode:string;
  billingChoice:"ANNUAL_PROPOSED";
  status:"PENDING"|"PROCESSING"|"PAID"|"FAILED"|"CANCELLED";
  amountLkr:string;
  providerOrderId:string|null;
}

export interface ProposedAnnualPayment {
  checkoutOrderId:string;
  businessId:string;
  status:"PENDING"|"SUCCEEDED"|"FAILED"|"REFUNDED";
  initiationStatus:"RESERVED"|"INITIATING"|"INITIATED"|"UNKNOWN"|"FAILED";
  amountLkr:string;
  provider:"MOCK"|"BANK"|"OTHER";
  providerOrderId:string|null;
}

export interface AnnualServerVerification {
  evidenceOrigin:"SERVER_SIDE_MOCK_VERIFICATION"|"BROWSER_CALLBACK"|"UNVERIFIED";
  provider:"MOCK"|"BANK"|"OTHER";
  providerOrderId:string;
  transactionId:string;
  status:"SUCCEEDED"|"PENDING"|"FAILED";
  currency:"LKR"|string;
  amountLkr:string;
  verifiedAt:Date;
}

export interface AnnualActivationPreflightInput {
  /** Must originate from authoritative DB fields, not from a client-provided quote. */
  sourcePlan:AnnualQuotePlan;
  businessId:string;
  existingSubscriptionId:string|null;
  outstandingPaymentAttempts:number;
  trialReservationExists:boolean;
  promotionReservationExists:boolean;
  checkout:ProposedAnnualCheckout;
  payment:ProposedAnnualPayment;
  /**
   * Hypothetical evidence; even this has no authority to activate.
   * A future service MUST obtain verification itself from its trusted adapter.
   */
  verification:AnnualServerVerification|null;
  /** A future authorized service must derive this from the Sri Lanka clock. */
  proposedSriLankaStartDate:string;
  /** Passed only by internal callers; not exposed by an HTTP route. */
  reviewedAt:Date;
}

export interface AnnualCalendarPeriodPreview{
  /** Inclusive service start in Asia/Colombo civil date. */
  fromDate:string;
  /** Exclusive service anniversary in Asia/Colombo civil date. */
  throughExclusiveDate:string;
  invoiceLimitPerCalendarMonth:30;
  invoiceResetBoundary:"FIRST_DAY_OF_EACH_SRI_LANKA_CALENDAR_MONTH";
}

export type AnnualActivationPreflightResult =
  | {
    reviewPassed:false;
    code:AnnualPreflightRejection;
    activationAuthorized:false;
    customerPaymentEnabled:false;
  }
  | {
    reviewPassed:true;
    quote:AnnualSubscriptionQuote;
    coverage:AnnualCalendarPeriodPreview;
    activationAuthorized:false;
    customerPaymentEnabled:false;
    nextStep:"INDEPENDENT_ANNUAL_SETTLEMENT_AND_ARREARS_REVIEW";
  };

const ISO_DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const POSITIVE_AMOUNT=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;

function invalid(code:AnnualPreflightRejection):AnnualActivationPreflightResult{
  return {reviewPassed:false,code,activationAuthorized:false,customerPaymentEnabled:false};
}

/** Strict Sri Lankan calendar DATE preview, not a UTC timestamp or 365 days. */
export function annualSriLankaServiceWindow(
  startDate:string
):AnnualCalendarPeriodPreview{
  const match=typeof startDate==="string"?ISO_DATE.exec(startDate):null;
  if(!match)throw new RangeError("ANNUAL_PREFLIGHT_INVALID_DATE");
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
  if(year<2000||year>9997||month<1||month>12||day<1||day>31)
    throw new RangeError("ANNUAL_PREFLIGHT_INVALID_DATE");
  const start=new Date(Date.UTC(year,month-1,day));
  if(start.toISOString().slice(0,10)!==startDate)
    throw new RangeError("ANNUAL_PREFLIGHT_INVALID_DATE");
  const nextYear=year+1;
  const lastDayOfSameMonthNextYear=
    new Date(Date.UTC(nextYear,month,0)).getUTCDate();
  const anniversaryDay=Math.min(day,lastDayOfSameMonthNextYear);
  const anniversary=new Date(Date.UTC(nextYear,month-1,anniversaryDay));
  return {
    fromDate:startDate,
    throughExclusiveDate:anniversary.toISOString().slice(0,10),
    invoiceLimitPerCalendarMonth:30,
    invoiceResetBoundary:"FIRST_DAY_OF_EACH_SRI_LANKA_CALENDAR_MONTH",
  };
}

function sameAmount(a:string,b:string):boolean{
  return typeof a==="string"&&typeof b==="string"&&
    POSITIVE_AMOUNT.test(a)&&POSITIVE_AMOUNT.test(b)&&a!=="0.00"&&
    a===b;
}

/**
 * Preflight only. Its strongest output still has activationAuthorized:false.
 * Never wire this function directly to checkout/settlement as a write permit.
 */
export function assessAnnualActivationPreflight(
  c:AnnualActivationPreflightInput
):AnnualActivationPreflightResult{
  if(process.env.NODE_ENV!=="development"||
     process.env.NOTETO_ANNUAL_ACTIVATION_PREFLIGHT_ENABLED!=="true")
    return invalid("ANNUAL_PREFLIGHT_DISABLED");

  let quote:AnnualSubscriptionQuote;
  try{quote=quoteAnnualSubscription(c.sourcePlan);}
  catch(error){
    if(error instanceof AnnualQuoteError)return invalid("ANNUAL_PREFLIGHT_INVALID_PLAN");
    throw error;
  }
  let coverage:AnnualCalendarPeriodPreview;
  try{coverage=annualSriLankaServiceWindow(c.proposedSriLankaStartDate);}
  catch{return invalid("ANNUAL_PREFLIGHT_INVALID_DATE");}

  if(!c.businessId||
     c.checkout.businessId!==c.businessId||
     c.payment.businessId!==c.businessId||
     c.payment.checkoutOrderId!==c.checkout.id||
     !c.checkout.id)
    return invalid("ANNUAL_PREFLIGHT_BUSINESS_CONTEXT_MISMATCH");

  if(c.existingSubscriptionId!==null)
    return invalid("ANNUAL_PREFLIGHT_EXISTING_SUBSCRIPTION");
  if(c.trialReservationExists||c.promotionReservationExists)
    return invalid("ANNUAL_PREFLIGHT_PENDING_FREE_OFFER");
  if(!Number.isSafeInteger(c.outstandingPaymentAttempts)||
     c.outstandingPaymentAttempts!==1)
    return invalid("ANNUAL_PREFLIGHT_PAYMENT_ATTEMPTS_REQUIRE_REVIEW");

  if(c.checkout.billingChoice!=="ANNUAL_PROPOSED"||
     c.checkout.sourceMonthlyPlanCode!==quote.sourcePlanCode||
     c.checkout.status!=="PROCESSING"||
     !c.checkout.providerOrderId)
    return invalid("ANNUAL_PREFLIGHT_CHECKOUT_INVALID");

  if(c.payment.status!=="PENDING"||
     c.payment.initiationStatus!=="INITIATED"||
     c.payment.provider!=="MOCK"||
     c.payment.providerOrderId!==c.checkout.providerOrderId)
    return invalid("ANNUAL_PREFLIGHT_PAYMENT_INVALID");

  if(!c.verification)
    return invalid("ANNUAL_PREFLIGHT_VERIFICATION_REQUIRED");
  const v=c.verification;
  if(v.evidenceOrigin!=="SERVER_SIDE_MOCK_VERIFICATION"||
     v.provider!=="MOCK"||
     v.providerOrderId!==c.checkout.providerOrderId||
     !v.transactionId.startsWith("mock_txn_"))
    return invalid("ANNUAL_PREFLIGHT_UNTRUSTED_VERIFICATION");

  if(v.status!=="SUCCEEDED"||v.currency!=="LKR")
    return invalid("ANNUAL_PREFLIGHT_NOT_PAID");
  if(!sameAmount(quote.proposedAnnualPriceLkr,c.checkout.amountLkr)||
     !sameAmount(c.checkout.amountLkr,c.payment.amountLkr)||
     !sameAmount(c.payment.amountLkr,v.amountLkr))
    return invalid("ANNUAL_PREFLIGHT_PRICE_MISMATCH");
  if(!(v.verifiedAt instanceof Date)||
     !Number.isFinite(v.verifiedAt.getTime())||
     !(c.reviewedAt instanceof Date)||
     !Number.isFinite(c.reviewedAt.getTime())||
     v.verifiedAt.getTime()>c.reviewedAt.getTime())
    return invalid("ANNUAL_PREFLIGHT_VERIFICATION_TIME_INVALID");

  return {
    reviewPassed:true,quote,coverage,
    activationAuthorized:false,customerPaymentEnabled:false,
    nextStep:"INDEPENDENT_ANNUAL_SETTLEMENT_AND_ARREARS_REVIEW"
  };
}
