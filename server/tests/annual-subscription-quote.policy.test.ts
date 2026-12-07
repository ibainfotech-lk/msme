import assert from "node:assert/strict";
import test from "node:test";
import {
  AnnualQuoteError,quoteAnnualSubscription,
  type AnnualQuotePlan
} from "../src/modules/subscriptions/annual-subscription-quote.policy";

const paid:AnnualQuotePlan={
  code:"NOTETO_MONTHLY",name:"Noteto Package 1.0",
  priceLkr:"499.00",billingInterval:"MONTHLY",
  invoiceLimit:30,trialDays:0,isActive:true
};
function rejects(plan:AnnualQuotePlan,code:string){
  assert.throws(()=>quoteAnnualSubscription(plan),(err:unknown)=>{
    assert.ok(err instanceof AnnualQuoteError);
    assert.equal(err.code,code);
    return true;
  });
}
test("monthly LKR 499 provides 12 month annual quote at 10 month price",()=>{
  const quote=quoteAnnualSubscription(paid);
  assert.equal(quote.currency,"LKR");
  assert.equal(quote.monthlyPriceLkr,"499.00");
  assert.equal(quote.annualFullPriceLkr,"5988.00");
  assert.equal(quote.proposedAnnualPriceLkr,"4990.00");
  assert.equal(quote.annualSavingLkr,"998.00");
  assert.equal(quote.annualDiscountPercent,"16.67");
  assert.equal(quote.annualDiscountEquivalentMonths,2);
  assert.equal(quote.annualBillableEquivalentMonths,10);
  assert.equal(quote.coverageCalendarMonths,12);
});
test("30 monthly invoices remain 30 for every calendar month, NOT a yearly pool",()=>{
  const q=quoteAnnualSubscription(paid);
  assert.equal(q.invoiceLimitPerCalendarMonth,30);
  assert.equal(q.invoiceLimitIsMonthly,true);
  assert.equal(q.coverageCalendarMonths,12);
  assert.equal("annualInvoicePool" in q,false);
});
test("annual quote cannot collect, activate, stack promotional months or grant trial",()=>{
  const q=quoteAnnualSubscription(paid);
  assert.equal(q.checkoutEnabled,false);
  assert.equal(q.paymentActionAllowed,false);
  assert.equal(q.subscriptionActivated,false);
  assert.equal(q.threeMonthTrialSeparate,true);
  assert.equal(q.promotionalOffersNotStacked,true);
  assert.equal(q.priceStatus,"PROPOSED_NOT_ACTIVE");
});
test("quote uses database monthly price rather than hardcoding 499",()=>{
  const q=quoteAnnualSubscription({...paid,priceLkr:"599.50"});
  assert.equal(q.annualFullPriceLkr,"7194.00");
  assert.equal(q.proposedAnnualPriceLkr,"5995.00");
  assert.equal(q.annualSavingLkr,"1199.00");
});
test("no quote for yearly, inactive, zero-price, trial, or altered monthly limit",()=>{
  for(const p of [
    {...paid,billingInterval:"YEARLY" as const},
    {...paid,isActive:false},
    {...paid,priceLkr:"0.00"},
    {...paid,trialDays:90},
    {...paid,invoiceLimit:360},
    {...paid,invoiceLimit:28},
  ])rejects(p,
    p.priceLkr==="0.00"?
      "ANNUAL_QUOTE_INVALID_PRICE":"ANNUAL_QUOTE_PLAN_NOT_ELIGIBLE");
});
test("reject malformed amounts and unsafe DECIMAL(12,2) overflow",()=>{
  for(const priceLkr of [
    "499","499.0","499.000","1e3","-499.00","1,000.00",
    "9999999999.99","abc"
  ])rejects({...paid,priceLkr},"ANNUAL_QUOTE_INVALID_PRICE");
});
test("other paid eligible plans use same explicit 10-for-12 formula",()=>{
  const q=quoteAnnualSubscription({...paid,priceLkr:"0.01"});
  assert.equal(q.annualFullPriceLkr,"0.12");
  assert.equal(q.proposedAnnualPriceLkr,"0.10");
  assert.equal(q.annualSavingLkr,"0.02");
});
