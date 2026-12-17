import assert from "node:assert/strict";
import {test} from "node:test";
import {assessProposedAnnualRenewal,type ProposedAnnualRenewal} from "../src/modules/subscriptions/annual-renewal-design.policy";
function c():ProposedAnnualRenewal{return {
 businessId:"A",subscriptionBusinessId:"A",checkoutBusinessId:"A",paymentBusinessId:"A",
 annualPriceLkr:"4990.00",checkoutAmountLkr:"4990.00",paymentAmountLkr:"4990.00",
 paymentCurrency:"LKR",verifiedProviderPayment:true,providerTransactionId:"mock_only",
 priorPeriodEndDate:null,candidateStartDate:"2027-01-01",existingActiveSubscription:false,
 unresolvedPaymentAttempts:0,hasOutstandingMonthlyDues:false,trialOrPromotionReserved:false
};}
test("hypothetical initial annual assessment NEVER activates",()=>{
 const r=assessProposedAnnualRenewal(c());
 assert.equal(r.reviewPassed,true);assert.equal(r.proposedPeriodEndDate,"2028-01-01");
 assert.equal(r.activationAuthorized,false);assert.equal(r.renewalAuthorized,false);
 assert.equal(r.customerPaymentEnabled,false);
});
test("renewal must start at existing exclusive expiry",()=>{
 const x={...c(),existingActiveSubscription:true,priorPeriodEndDate:"2028-01-01",candidateStartDate:"2028-01-01"};
 assert.equal(assessProposedAnnualRenewal(x).reviewPassed,true);
 assert.equal(assessProposedAnnualRenewal({...x,candidateStartDate:"2028-01-02"}).code,"RENEWAL_GAP_OR_OVERLAP");
});
test("tenant mismatch, duplicate attempts and debt are rejected",()=>{
 const x=c();
 assert.equal(assessProposedAnnualRenewal({...x,paymentBusinessId:"B"}).code,"TENANT_MISMATCH");
 assert.equal(assessProposedAnnualRenewal({...x,unresolvedPaymentAttempts:2}).code,"UNRESOLVED_ATTEMPTS");
 assert.equal(assessProposedAnnualRenewal({...x,hasOutstandingMonthlyDues:true}).code,"MONTHLY_DUES_REQUIRES_RECONCILIATION");
});
test("bad verification, prices, missing prior pointer and offers fail closed",()=>{
 const x=c();
 assert.equal(assessProposedAnnualRenewal({...x,verifiedProviderPayment:false}).code,"INVALID_PAYMENT");
 assert.equal(assessProposedAnnualRenewal({...x,checkoutAmountLkr:"499.00"}).code,"INVALID_PAYMENT");
 assert.equal(assessProposedAnnualRenewal({...x,existingActiveSubscription:true}).code,"EXISTING_SUBSCRIPTION_REQUIRES_REVIEW");
 assert.equal(assessProposedAnnualRenewal({...x,trialOrPromotionReserved:true}).code,"FREE_OFFER_REQUIRES_REVIEW");
});