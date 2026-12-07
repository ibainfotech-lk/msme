/**
 * F.17.7a — READ-ONLY proposed annual discount for Noteto Package 1.0.
 *
 * This module does not create a YEARLY plan, checkout order, subscription,
 * invoice, trial, promotion redemption, payment or cashbook entry. The current
 * settlement flow explicitly accepts MONTHLY plans only. Annual settlement
 * needs a separate authorization and end-to-end billing review.
 */
export interface AnnualQuotePlan {
  code:string;
  name:string;
  priceLkr:string; // authoritative monthly plan price from subscription_plans
  billingInterval:"MONTHLY"|"YEARLY";
  invoiceLimit:number;
  trialDays:number;
  isActive:boolean;
}
export class AnnualQuoteError extends Error {
  constructor(public readonly code:string){
    super(code);
    this.name="AnnualQuoteError";
  }
}
export interface AnnualSubscriptionQuote {
  sourcePlanCode:string;
  sourcePlanName:string;
  currency:"LKR";
  monthlyPriceLkr:string;
  annualFullPriceLkr:string;
  proposedAnnualPriceLkr:string;
  annualSavingLkr:string;
  annualDiscountPercent:"16.67";
  annualDiscountEquivalentMonths:2;
  annualBillableEquivalentMonths:10;
  coverageCalendarMonths:12;
  invoiceLimitPerCalendarMonth:number;
  invoiceLimitIsMonthly:true;
  threeMonthTrialSeparate:true;
  promotionalOffersNotStacked:true;
  checkoutEnabled:false;
  paymentActionAllowed:false;
  subscriptionActivated:false;
  priceStatus:"PROPOSED_NOT_ACTIVE";
}
const moneyPattern=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const maxDbCents=999999999999n; // DECIMAL(12,2)
function cents(value:string):bigint{
  if(!moneyPattern.test(value))throw new AnnualQuoteError("ANNUAL_QUOTE_INVALID_PRICE");
  const [major,fraction]=value.split(".");
  const v=BigInt(major)*100n+BigInt(fraction);
  if(v<=0n||v*12n>maxDbCents)
    throw new AnnualQuoteError("ANNUAL_QUOTE_INVALID_PRICE");
  return v;
}
function lkr(v:bigint):string{
  return String(v/100n)+"."+String(v%100n).padStart(2,"0");
}
/**
 * Proposed annual rate is exactly 10 x the monthly plan price, i.e. two
 * equivalent months free against twelve monthly payments (16.67% discount).
 * Do not infer trial eligibility from this quotation. Customer billing is
 * intentionally disabled until annual settlement, refunds and renewal pass.
 */
export function quoteAnnualSubscription(plan:AnnualQuotePlan):AnnualSubscriptionQuote{
  if(!plan||!plan.isActive||plan.billingInterval!=="MONTHLY"||
     plan.trialDays!==0||!plan.code||!plan.name||
     !Number.isSafeInteger(plan.invoiceLimit)||
     plan.invoiceLimit!==30){
    throw new AnnualQuoteError("ANNUAL_QUOTE_PLAN_NOT_ELIGIBLE");
  }
  const monthly=cents(plan.priceLkr);
  const annualFull=monthly*12n;
  const annualProposed=monthly*10n;
  return {
    sourcePlanCode:plan.code,
    sourcePlanName:plan.name,
    currency:"LKR",
    monthlyPriceLkr:lkr(monthly),
    annualFullPriceLkr:lkr(annualFull),
    proposedAnnualPriceLkr:lkr(annualProposed),
    annualSavingLkr:lkr(annualFull-annualProposed),
    annualDiscountPercent:"16.67",
    annualDiscountEquivalentMonths:2,
    annualBillableEquivalentMonths:10,
    coverageCalendarMonths:12,
    invoiceLimitPerCalendarMonth:plan.invoiceLimit,
    invoiceLimitIsMonthly:true,
    threeMonthTrialSeparate:true,
    promotionalOffersNotStacked:true,
    checkoutEnabled:false,
    paymentActionAllowed:false,
    subscriptionActivated:false,
    priceStatus:"PROPOSED_NOT_ACTIVE"
  };
}
