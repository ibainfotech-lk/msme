/**
 * F.17.7d — NON-AUTHORIZING annual renewal/settlement design assessment.
 * Pure review only: no trust in caller-provided provider assertions, and no writes.
 * Payment, checkout, ledger, and subscription state must be read/locked from DB
 * and verified through a trusted adapter in a future independently reviewed service.
 */
import {annualSriLankaServiceWindow} from "./annual-activation-preflight.policy";

export interface ProposedAnnualRenewal {
  businessId:string;
  subscriptionBusinessId:string;
  checkoutBusinessId:string;
  paymentBusinessId:string;
  annualPriceLkr:string;
  checkoutAmountLkr:string;
  paymentAmountLkr:string;
  paymentCurrency:string;
  verifiedProviderPayment:boolean; // hypothetical only, NOT proof
  providerTransactionId:string|null;
  priorPeriodEndDate:string|null;
  candidateStartDate:string;
  existingActiveSubscription:boolean;
  unresolvedPaymentAttempts:number;
  hasOutstandingMonthlyDues:boolean;
  trialOrPromotionReserved:boolean;
}
export type AnnualReviewCode =
  "REVIEW_ONLY"|"TENANT_MISMATCH"|"INVALID_PAYMENT"|"UNRESOLVED_ATTEMPTS"|
  "EXISTING_SUBSCRIPTION_REQUIRES_REVIEW"|"MONTHLY_DUES_REQUIRES_RECONCILIATION"|
  "FREE_OFFER_REQUIRES_REVIEW"|"INVALID_PERIOD"|"RENEWAL_GAP_OR_OVERLAP";
export interface AnnualReviewResult {
  code:AnnualReviewCode;
  reviewPassed:boolean;
  proposedPeriodEndDate:string|null;
  activationAuthorized:false;
  renewalAuthorized:false;
  customerPaymentEnabled:false;
}
const money=/^(?:0|[1-9]\d{0,9})\.\d{2}$/;
function result(code:AnnualReviewCode,end:string|null=null):AnnualReviewResult{
  return {code,reviewPassed:code==="REVIEW_ONLY",proposedPeriodEndDate:end,
    activationAuthorized:false,renewalAuthorized:false,customerPaymentEnabled:false};
}
/**
 * First activation may have no prior end. Renewals must meet the previous
 * exclusive anniversary exactly; do not silently overlap or extend late payers.
 * Dates are proposed civil dates only; no UTC instant entitlement is created.
 */
export function assessProposedAnnualRenewal(c:ProposedAnnualRenewal):AnnualReviewResult {
  if(!c||!c.businessId||[c.subscriptionBusinessId,c.checkoutBusinessId,c.paymentBusinessId]
    .some(id=>id!==c.businessId))return result("TENANT_MISMATCH");
  if(!money.test(c.annualPriceLkr)||c.annualPriceLkr==="0.00"||
     c.checkoutAmountLkr!==c.annualPriceLkr||c.paymentAmountLkr!==c.annualPriceLkr||
     c.paymentCurrency!=="LKR"||!c.verifiedProviderPayment||!c.providerTransactionId)
    return result("INVALID_PAYMENT");
  if(!Number.isSafeInteger(c.unresolvedPaymentAttempts)||c.unresolvedPaymentAttempts!==0)
    return result("UNRESOLVED_ATTEMPTS");
  if(c.hasOutstandingMonthlyDues)return result("MONTHLY_DUES_REQUIRES_RECONCILIATION");
  if(c.trialOrPromotionReserved)return result("FREE_OFFER_REQUIRES_REVIEW");
  if(c.existingActiveSubscription && c.priorPeriodEndDate===null)
    return result("EXISTING_SUBSCRIPTION_REQUIRES_REVIEW");
  if(!c.existingActiveSubscription && c.priorPeriodEndDate!==null)
    return result("EXISTING_SUBSCRIPTION_REQUIRES_REVIEW");
  let coverage;
  try {
    coverage=annualSriLankaServiceWindow(c.candidateStartDate);
    if(c.priorPeriodEndDate!==null)annualSriLankaServiceWindow(c.priorPeriodEndDate);
  }catch{return result("INVALID_PERIOD");}
  if(c.priorPeriodEndDate!==null && c.priorPeriodEndDate!==c.candidateStartDate)
    return result("RENEWAL_GAP_OR_OVERLAP");
  return result("REVIEW_ONLY",coverage.throughExclusiveDate);
}
